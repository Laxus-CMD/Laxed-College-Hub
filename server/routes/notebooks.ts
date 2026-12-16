import { randomUUID,createHash } from 'node:crypto'
import express,{Router} from 'express'
import {z} from 'zod'
import type {Db} from '../db.ts'
import {HttpError,parse,requireAuth} from '../http.ts'
import {RateLimiter} from '../rateLimit.ts'

const id=z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/)
const base=z.object({accountId:z.string().uuid()})
const doc=base.extend({id})
const revision=z.string().uuid()
const part=z.number().int().min(0).max(99)
const actions=z.discriminatedUnion('op',[
 base.extend({op:z.literal('list')}),
 doc.extend({op:z.literal('get'),revision,part}),
 doc.extend({op:z.literal('remove'),revision}),
 doc.extend({op:z.literal('put'),revision:revision.nullable(),part,upload:revision,payload:z.string().min(4).max(2796204).base64()}),
 doc.extend({op:z.literal('finish'),revision:revision.nullable(),upload:revision,title:z.string().max(120),digest:z.string().regex(/^[a-f0-9]{64}$/),parts:z.number().int().min(1).max(100)})
])

export function notebookRoutes(db:Db){
 const router=Router()
 const rate=new RateLimiter(db,'notebook',300,60)
 router.post('/',requireAuth,async(req,_res,next)=>{
  const wait=await rate.hit(req.user!.id)
  if(wait)throw new HttpError(429,'Try again shortly.',{retryAfter:wait})
  next()
 },express.json({limit:'3mb'}),async(req,res)=>{
 const a=parse(actions,req.body)
 const user=req.user!.id
 if(user!==a.accountId)throw new HttpError(409,'Your account changed. Open the Library again.')
 res.set('Cache-Control','no-store')
 if(a.op==='list'){
  const {rows}=await db.query('SELECT doc_id AS id,title,revision,digest,parts,updated_at AS updated FROM notebook_snapshots WHERE user_id=$1 ORDER BY updated_at DESC',[user])
  res.json({docs:rows});return
 }
 const pair=[user,a.id]
 if(a.op==='get'){
  const {rows}=await db.query<{payload:Uint8Array}>('SELECT p.payload FROM notebook_parts p JOIN notebook_snapshots s ON s.user_id=p.user_id AND s.doc_id=p.doc_id AND s.revision=p.upload WHERE p.user_id=$1 AND p.doc_id=$2 AND p.upload=$3 AND p.part=$4',[...pair,a.revision,a.part])
  if(!rows[0])throw new HttpError(409,'The account copy changed. Refresh the list.')
  res.json({payload:Buffer.from(rows[0].payload).toString('base64')});return
 }
 const result=await db.tx(async t=>{
   await t.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[user])
   const current=(await t.query<{revision:string}>('SELECT revision FROM notebook_snapshots WHERE user_id=$1 AND doc_id=$2',pair)).rows[0]?.revision??null
   if(current!==a.revision)throw new HttpError(409,'Another device changed this notebook. Keep both copies and review them.')
   if(a.op==='remove'){
     await t.query('DELETE FROM notebook_snapshots WHERE user_id=$1 AND doc_id=$2',pair)
     await t.query('DELETE FROM notebook_parts WHERE user_id=$1 AND doc_id=$2',pair)
     return {removed:true}
   }
   if(a.upload===current)throw new HttpError(409,'Start a new upload.')
   if(a.op==='put'){
    const bytes=Buffer.from(a.payload,'base64')
    if(bytes.length>2097152)throw new HttpError(413,'This part is too large.')
    if(a.part===0)await t.query("DELETE FROM notebook_parts p WHERE user_id=$1 AND created_at<now()-interval '1 day' AND NOT EXISTS (SELECT 1 FROM notebook_snapshots s WHERE s.user_id=p.user_id AND s.doc_id=p.doc_id AND s.revision=p.upload)",[user])
    const usage=(await t.query<{used:string;n:string}>('SELECT sum(octet_length(payload)) AS used,count(*) AS n FROM notebook_parts WHERE user_id=$1',[user])).rows[0]!
    if(Number(usage.used)+bytes.length>512*1024*1024||Number(usage.n)>=3000)throw new HttpError(413,'Account notebook storage is full. Remove unused copies or retry tomorrow.')
    await t.query('INSERT INTO notebook_parts(user_id,doc_id,upload,part,payload) VALUES ($1,$2,$3,$4,$5) ON CONFLICT(user_id,doc_id,upload,part) DO UPDATE SET payload=excluded.payload',[...pair,a.upload,a.part,bytes])
    return {part:a.part}
   }
   const hash=createHash('sha256')
   for(let i=0;i<a.parts;i++){
    const row=(await t.query<{payload:Uint8Array}>('SELECT payload FROM notebook_parts WHERE user_id=$1 AND doc_id=$2 AND upload=$3 AND part=$4',[...pair,a.upload,i])).rows[0]
    if(!row)throw new HttpError(422,'Upload incomplete. Retry sync.')
    hash.update(row.payload)
   }
   if(hash.digest('hex')!==a.digest)throw new HttpError(422,'Notebook verification failed.')
   const next=randomUUID()
   await t.query('UPDATE notebook_parts SET upload=$4 WHERE user_id=$1 AND doc_id=$2 AND upload=$3 AND part<$5',[...pair,a.upload,next,a.parts])
   await t.query('INSERT INTO notebook_snapshots(user_id,doc_id,title,revision,digest,parts) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT(user_id,doc_id) DO UPDATE SET title=excluded.title,revision=excluded.revision,digest=excluded.digest,parts=excluded.parts,updated_at=now()',[...pair,a.title,next,a.digest,a.parts])
   if(current)await t.query('DELETE FROM notebook_parts WHERE user_id=$1 AND doc_id=$2 AND upload=$3',[...pair,current])
   return {revision:next}
 })
 res.json(result)
 })
 return router
}

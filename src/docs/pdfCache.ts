import {getAsset} from './assets'
import type {Db} from './db'
import type {PdfDocument,PdfLoader} from './pdf'

type Entry={doc:Promise<PdfDocument>;users:number}
const pool=new Map<string,Entry>()
function drop(key:string,entry:Entry){
 if(pool.get(key)!==entry)return
 pool.delete(key)
 void entry.doc.then(doc=>doc.destroy(),()=>{})
}
// A preview of another PDF must not destroy the active page's worker.
export function documentFor(db:Db,hash:string,load:PdfLoader){
 const key=db.name+'/'+hash
 let current=pool.get(key)
 if(!current){
   const doc=getAsset(db,hash).then(row=>{if(!row)throw Error('Missing PDF');return load(row.bytes)})
   current={doc,users:0}
   pool.set(key,current)
 }
 const entry=current
 entry.users++
 return {doc:entry.doc,release(){
  entry.users--
  queueMicrotask(()=>{if(!entry.users)drop(key,entry)})
 }}
}
export function releasePdf(){for(const [key,entry] of pool)drop(key,entry)}

import {request} from '@/features/auth/api'
import {useAuthStore} from '@/store/useAuthStore'
import {sha256Hex} from './assets'
import {dbName,type Db,type DocMeta} from './db'
import {exportChdoc,importChdoc} from './chdoc'
export type Remote={id:string;title:string;revision:string;parts:number;digest:string;updated:string}
const size=2*1024*1024
function check(db:Db,accountId:string){
 if(useAuthStore.getState().account?.id!==accountId||db.name!==dbName({kind:'account',id:accountId}))throw Error('Account changed. Reopen the Library.')
}
async function send<T>(db:Db,accountId:string,op:string,data:object={}){
 check(db,accountId)
 const result=await request<T>('POST','/notebooks',{accountId,op,...data})
 check(db,accountId)
 if(!result)throw Error('Notebook sync is unavailable. The local copy is safe.')
 return result
}
export const listRemote=(db:Db,account:string)=>send<{docs:Remote[]}>(db,account,'list')
export const removeRemote=(db:Db,account:string,d:Remote)=>send(db,account,'remove',{id:d.id,revision:d.revision})

function encode(bytes:Uint8Array){
 let s=''
 for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192))
 return btoa(s)
}
async function link(db:Db,d:DocMeta,id:string,revision:string){
 const tx=db.transaction(['docs','outbox'],'readwrite')
 const store=tx.objectStore('docs')
 const current=await store.get(d.id)
 if(current&&current.cloud?.revision===d.cloud?.revision){
   await store.put({...current,cloud:{id,revision,saved:d.updatedAt}})
   if(current.updatedAt===d.updatedAt){
    let cur=await tx.objectStore('outbox').index('by-doc').openCursor(d.id)
    while(cur){await cur.delete();cur=await cur.continue()}
   }
 }
 await tx.done
}
export async function upload(db:Db,account:string,d:DocMeta,progress:(msg:string)=>void,separate=false){
 check(db,account)
 const id=separate?crypto.randomUUID():d.cloud?.id??d.id
 const revision=separate?null:d.cloud?.revision??null
 const archive=await exportChdoc(db,d.id,__APP_VERSION__)
 const bytes=new Uint8Array(await archive.arrayBuffer())
 const parts=Math.ceil(bytes.length/size)
 if(parts>100)throw Error('Over 200 MB. Download a local backup instead.')
 const digest=await sha256Hex(bytes)
 const upload=crypto.randomUUID()
 const common={upload,revision,id}
 for(let part=0;part<parts;part++){
   progress('Uploading '+(part+1)+' of '+parts)
   await send(db,account,'put',{...common,part,payload:encode(bytes.subarray(part*size,(part+1)*size))})
 }
 const saved=await send<{revision:string}>(db,account,'finish',{...common,parts,digest,title:d.title})
 await link(db,d,id,saved.revision)
}
export async function download(db:Db,account:string,d:Remote,progress:(msg:string)=>void){
 const chunks:BlobPart[]=[]
 if(!Number.isInteger(d.parts)||d.parts<1||d.parts>100)throw Error('Invalid account copy.')
 for(let part=0;part<d.parts;part++){
  progress('Downloading '+(part+1)+' of '+d.parts)
  const {payload}=await send<{payload:string}>(db,account,'get',{id:d.id,revision:d.revision,part})
  chunks.push(Uint8Array.from(atob(payload),c=>c.charCodeAt(0)))
 }
 const archive=new Blob(chunks)
 if(await sha256Hex(await archive.arrayBuffer())!==d.digest)throw Error('Verification failed. Your notebooks are untouched.')
 check(db,account)
 const doc=await importChdoc(db,archive)
 await link(db,doc,d.id,d.revision)
 return doc.id
}
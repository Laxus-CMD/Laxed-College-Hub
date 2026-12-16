import {useEffect,useState} from 'react'
import {Cloud,CloudDownload,CloudUpload,Trash2} from 'lucide-react'
import {Button,IconButton} from '@/components/ui/Button'
import {Dialog} from '@/components/ui/Dialog'
import {useDocsStore} from './useDocsStore'
import type {Db,DocMeta} from './db'
import {listRemote,upload,download,removeRemote,type Remote} from './cloud'

export default function AccountCopies({account,db,docs,close}:{account:string;db:Db;docs:DocMeta[];close:()=>void}){
 const [remote,set]=useState<Remote[]>([])
 const [busy,progress]=useState('Checking account…')
 const [error,fail]=useState('')
 const [ready,enable]=useState(false)
 const [notice,say]=useState('')
 const [confirm,ask]=useState('')
 const [selected,select]=useState('')
 useEffect(()=>{
  let live=true
  listRemote(db,account).then(({docs})=>{if(live){set(docs);enable(true)}}).catch(e=>{if(live)fail(e.message)}).finally(()=>{if(live)progress('')})
  return ()=>{live=false}
 },[db,account])
 const run=async(job:()=>Promise<unknown>,message:string)=>{
  if(busy)return
  fail('');say('');progress('Working…');ask('')
  try{
   await job()
   await useDocsStore.getState().refresh()
   set((await listRemote(db,account)).docs)
   say(message)
  }catch(e){fail(e instanceof Error?e.message:'Could not sync. Your local copy is safe.')}
  finally{progress('')}
 }
 const doc=docs.find(d=>d.id===selected)
 const copy=remote.find(r=>r.id===(doc?.cloud?.id??doc?.id))
 const conflict=doc&&((doc.cloud?.revision??null)!==(copy?.revision??null))
 return <Dialog title="Account copies" onClose={close}><div className="grid gap-4 text-sm">
 <p className="text-muted">Sync on demand. Uploads include pages, photos and PDFs. Downloads create a separate notebook on this device.</p>
 {error&&<p role="alert" className="text-bad">{error}</p>}
 {(busy||notice)&&<p role="status">{busy||notice}</p>}
 {ready&&<>
 <label className="grid gap-2">On this device
 <select className="rounded-xl bg-fill px-3 py-3" disabled={!!busy} value={selected} onChange={e=>select(e.target.value)}><option value="">Choose a notebook</option>{docs.map(d=><option key={d.id} value={d.id}>{d.title}</option>)}</select>
 </label>
 {doc&&<>
 {conflict&&<p className="text-warn">The account copy changed or was removed. Upload separately to keep both versions.</p>}
 <Button variant="primary" disabled={!!busy} onClick={()=>void run(()=>upload(db,account,doc,progress,!!conflict),'Account copy verified.')}><CloudUpload size={16}/>{conflict?'Upload separately':copy?'Update account copy':'Upload to account'}</Button>
 </>}
 <h3 className="flex items-center gap-2 font-semibold"><Cloud size={16}/>In your account</h3>
 {!remote.length&&<p className="text-muted">No account copies yet.</p>}
 {remote.map(r=><div key={r.id} className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
 <div className="min-w-0 flex-1"><p className="truncate font-medium">{r.title}</p><p className="text-xs text-muted">{new Date(r.updated).toLocaleString()}</p></div>
 {confirm===r.id?<><Button variant="danger" onClick={()=>void run(()=>removeRemote(db,account,r),'Account copy removed. Local copies kept.')}>Remove from account</Button><Button onClick={()=>ask('')}>Keep</Button></>:<>
 <Button disabled={!!busy} onClick={()=>void run(()=>download(db,account,r,progress),'Verified copy added to Library.')}><CloudDownload size={16}/>Get copy</Button>
 <IconButton disabled={!!busy} label={'Remove '+r.title+' from account'} onClick={()=>ask(r.id)}><Trash2 size={16}/></IconButton></>}
 </div>)}
 </>}
 </div></Dialog>
}
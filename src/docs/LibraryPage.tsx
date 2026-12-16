import {lazy,Suspense} from 'react'
import {Cloud} from 'lucide-react'
import {BookOpen,ArrowUpRight,Ellipsis,FileText} from 'lucide-react'
import {Dialog} from '@/components/ui/Dialog'
import {useScheduleStore} from '@/store/scoped'
import {useScheduleStore as allSchedule} from '@/store/useScheduleStore'
import {useTerm} from '@/store/terms'
import {Preview} from './Preview'
import {putAsset} from './assets'
import {readPdf} from './pdf'
import {uid} from './pages'
import {Select} from '@/components/ui/Field'
import './notebook.css'
import { Archive, ArchiveRestore, FileUp, Pencil, Plus, Search, Star, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button, IconButton } from '@/components/ui/Button'
import { Card, EmptyNote } from '@/components/ui/Card'
import { Input } from '@/components/ui/Field'
import { PageHeader } from '@/components/ui/PageHeader'
import { SegmentedTabs } from '@/components/ui/Tabs'
import { openDocument } from '@/lib/route'
import { useAuthStore } from '@/store/useAuthStore'
import type { DocMeta } from './db'
import { gcAssets } from './assets'
import { COVERS, archiveDoc, createDoc, deleteDoc, updateDetails, setFavourite, type Cover } from './registry'
import { currentOwner, useDocsStore } from './useDocsStore'

/** Cover keys map to fixed hues here, so a theme change never recolours someone's notebook cover unexpectedly. */
const COVER_HUE: Record<Cover, string> = {
  indigo: '#5b6ad0',
  teal: '#2a9d8f',
  amber: '#d9962b',
  rose: '#d1537a',
  slate: '#64748b',
  green: '#4f9d5d',
}

const when = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

const AccountCopies=lazy(()=>import('./AccountCopies'))
type Tab = 'all' | 'archived' | 'favorites'

function DocCard({doc,busy,run,recent}:{doc:DocMeta;busy:boolean;run:(job:()=>Promise<unknown>)=>void;recent:boolean}){
 const db=useDocsStore(s=>s.db)!
 const courses=useScheduleStore(s=>s.courses)
 const [editing,edit]=useState(false)
 const [confirming,confirm]=useState(false)
 const [menu,show]=useState(false)
 const [title,rename]=useState(doc.title)
 const [color,paint]=useState<Cover>(COVERS.includes(doc.cover as Cover)?doc.cover as Cover:'slate')
 const [subject,assign]=useState(doc.subjectId??'')
 const course=courses.find(c=>c.id===doc.subjectId)
 const archived=doc.archivedAt!==null
 const hue=COVER_HUE[COVERS.includes(doc.cover as Cover)?doc.cover as Cover:'slate']
 return <li className="nb-book">
 <button className="nb-open" onClick={()=>openDocument(doc.id)} aria-label={'Open '+doc.title}>
 <span className="nb-cover" style={{backgroundColor:hue}}>
 <span className="nb-cover-copy"><BookOpen size={20}/><b>{course?.code||'Notebook'}</b></span>
 <span className="nb-page-sample"><Preview key={doc.updatedAt} db={db} docId={doc.id} pageId={doc.pageOrder[doc.current]}/></span>
 </span>
 <span className="nb-name">{doc.title}</span>
 <span className="nb-meta">{doc.cloud?(doc.cloud.saved===doc.updatedAt?'Account copy · ':'Local edits · '):''}{doc.pageOrder.length} {doc.pageOrder.length===1?'page':'pages'} · {when(doc.updatedAt)}</span>
 {recent&&<span className="nb-resume">Resume page {doc.current+1}<ArrowUpRight size={15}/></span>}
 </button>
 <div className="nb-book-actions">
 <IconButton label={(doc.favourite?'Remove from favourites ':'Favourite ')+doc.title} aria-pressed={doc.favourite} disabled={busy} onClick={()=>run(()=>setFavourite(db,doc.id,!doc.favourite))}><Star size={16} className={doc.favourite?'fill-current text-warn':''}/></IconButton>
 <IconButton label={'Options for '+doc.title} aria-expanded={menu} onClick={()=>show(!menu)}><Ellipsis size={18}/></IconButton>
 </div>
 {menu&&<Dialog title={doc.title} onClose={()=>{show(false);confirm(false);edit(false)}}>
 {editing?<form className="grid gap-4" onSubmit={e=>{
 e.preventDefault()
 run(async()=>{await updateDetails(db,doc.id,title,color,subject||null);edit(false);show(false)})
 }}>
 <Input autoFocus aria-label="Notebook title" value={title} maxLength={120} onChange={e=>rename(e.target.value)}/>
 <Select aria-label="Linked course" value={subject} onChange={e=>assign(e.target.value)}><option value="">General</option>{courses.map(c=><option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</Select>
 <div aria-label="Cover color" role="group" className="nb-row">{COVERS.map(c=><button key={c} type="button" className="nb-tone" style={{background:COVER_HUE[c]}} aria-label={c} aria-pressed={color===c} onClick={()=>paint(c)}/>)}</div>
 <Button variant="primary" type="submit" disabled={busy}>Save</Button>
 </form>:confirming?<div className="grid gap-3"><p>Delete all {doc.pageOrder.length} pages on this device? This cannot be undone.</p>
 <Button variant="destructive" disabled={busy} onClick={()=>run(()=>deleteDoc(db,doc.id))}>Delete for good</Button>
 <Button onClick={()=>confirm(false)}>Keep</Button></div>:<div className="grid gap-3">
 <Button aria-label={'Rename '+doc.title} onClick={()=>{rename(doc.title);edit(true)}}><Pencil size={16}/>Title, cover & course</Button>
 <Button disabled={busy} aria-label={(archived?'Restore ':'Archive ')+doc.title} onClick={()=>run(()=>archiveDoc(db,doc.id,!archived))}>{archived?<ArchiveRestore size={16}/>:<Archive size={16}/>}{archived?'Restore':'Archive'}</Button>
 <Button variant="danger" aria-label={'Delete '+doc.title} onClick={()=>confirm(true)}><Trash2 size={16}/>Delete</Button>
 </div>}
 </Dialog>}
 </li>
}

export default function LibraryPage() {
  const { status, docs, archived, error, db } = useDocsStore()
  const open = useDocsStore((s) => s.open)
  const refresh = useDocsStore((s) => s.refresh)
  const account = useAuthStore((s) => s.account)
  const guest = useAuthStore((s) => s.guest)
  const [cloud,showCloud]=useState(false)
  const [tab, setTab] = useState<Tab>('all')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  // Open this owner's database. Switching accounts closes the previous owner's first.
  useEffect(() => {
    const owner = currentOwner()
    if (owner) void open(owner).then(refresh)
    const update = () => void refresh()
    const channel=typeof BroadcastChannel==='undefined'?null:new BroadcastChannel('hub-notebooks')
    if(channel)channel.onmessage=update
    window.addEventListener("focus",update)
    return ()=>{channel?.close();window.removeEventListener("focus",update)}
  }, [account, guest, open,refresh])

  // Defer maintenance until idle. Never run against a different owner's database.
  useEffect(()=>{
    if(!db)return
    const timer=setTimeout(()=>{void gcAssets(db).catch(()=>{})},60000)
    return ()=>clearTimeout(timer)
  },[db])

  const term=useTerm()
  const courses=useScheduleStore(s=>s.courses)
  const all=allSchedule(s=>s.courses)
  const [course,filter]=useState('')
  const [matches,found]=useState<Set<string>>(new Set())
  const q=query.trim().toLowerCase()
  useEffect(()=>{
    if(!db||!q)return
    let live=true
    const timer=setTimeout(async()=>{

      const ids=new Set<string>()
      try{
        let row=await db.transaction('pages').store.openCursor()
        while(row&&live){
          const p=row.value.data
          if(p.background?.text?.toLowerCase().includes(q)||p.objects?.some(o=>(o.kind==='text'?o.text:o.alt).toLowerCase().includes(q)))ids.add(row.value.docId)
          row=await row.continue()
        }
        if(live)found(ids)
      }catch{if(live)setFailure('Page search unavailable. Showing title matches.')}
    },220)
    return ()=>{live=false;clearTimeout(timer)}
  },[db,q])
  const visible=useMemo(()=>[docs,archived].map(list=>list.filter(d=>{
   const linked=all.find(c=>c.id===d.subjectId)
   return (!linked||(linked.termId??'first')===term.id)&&(!course||d.subjectId===course)
  })),[docs,archived,all,term.id,course])
  const recent=visible[0]!.reduce<DocMeta|undefined>((a,b)=>!a||a.lastOpenedAt<b.lastOpenedAt?b:a,undefined)
  const shown=visible[tab==='archived'?1:0]!.filter(d=>(tab!=='favorites'||d.favourite)&&(!q||matches.has(d.id)||d.title.toLowerCase().includes(q)||courses.some(c=>c.id===d.subjectId&&(c.code+' '+c.name).toLowerCase().includes(q)))).sort((a,b)=>Number(b.id===recent?.id)-Number(a.id===recent?.id))
  const importPdf=async(file:File)=>{
    if(!db||busy)return
    setBusy(true);setFailure(null)
    try{
      const pdf=await readPdf(file)
      const asset=await putAsset(db,pdf.bytes,'application/pdf')
      const pages=pdf.pages.map(bg=>({id:uid(),template:'blank' as const,strokes:[],rev:0,background:{asset,...bg}}))
      const doc=await createDoc(db,{title:file.name.replace(/\.pdf$/i,''),subjectId:course||null},Date.now(),pages)
      await refresh()
      openDocument(doc.id)
    }catch(err){setFailure(err instanceof Error?err.message:'Could not import PDF.')}
    finally{setBusy(false)}
  }

  /** Every change goes through here: one at a time, then re-read, and a failure is said out loud. */
  const run = (job: () => Promise<unknown>) => {
    setBusy(true)
    setFailure(null)
    job()
      .then(() => refresh())
      .catch(() => setFailure('That change could not be saved on this device. Nothing was changed.'))
      .finally(() => setBusy(false))
  }

  const restore = async (file: File) => {
    setFailure(null)
    setNotice(null)
    setBusy(true)
    try {
      const { importChdoc } = await import('./chdoc')
      const doc = await importChdoc(db!, file)
      await refresh()
      setNotice(`Added "${doc.title}" from the backup. Nothing that was already here changed.`)
    } catch (err) {
      setFailure((err as Error)?.name === 'ChdocError' ? (err as Error).message : 'That file could not be added. Nothing was changed.')
    } finally {
      setBusy(false)
    }
  }

  const create = () =>
    run(async () => {
      const doc = await createDoc(db!, {subjectId:course||null})
      await refresh()
      openDocument(doc.id)
    })

  return (
    <>
      {account&&cloud&&db&&<Suspense fallback={<p role="status">Opening account copies…</p>}><AccountCopies key={account.id} db={db} account={account.id} docs={[...docs,...archived]} close={()=>showCloud(false)}/></Suspense>}
      <PageHeader
        title="Library"
        subtitle={term.name+" · Saved on this device"}
        actions={
          <>
            {account&&<Button disabled={!db||busy} onClick={()=>showCloud(true)}><Cloud size={16}/>Account copies</Button>}
            <label className="nb-file"><FileText size={16}/>Import PDF<input aria-label="Import PDF" type="file" className="sr-only" accept="application/pdf" disabled={busy||status!=='ready'} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void importPdf(f)}}/></label>
            <label className="motion-press inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-fill px-4 text-sm font-medium text-ink hover:bg-fill-strong pointer-coarse:h-10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent-fill">
              <FileUp className="size-4" aria-hidden="true" />
              Import backup
              <input
                type="file"
                accept=".chdoc,application/zip"
                className="sr-only"
                aria-label="Import backup"
                disabled={status !== 'ready' || busy}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void restore(f)
                }}
              />
            </label>
          <Button variant="primary" lively disabled={status !== 'ready' || busy} onClick={create}>
            <Plus className="size-4" aria-hidden="true" />
            New notebook
          </Button>
          </>
        }
      />

      {status === 'failed' ? (
        <Card role="alert">
          <p className="font-medium">Your notebooks could not be opened.</p>
          <p className="mt-1 text-sm text-muted">{error}</p>
          <Button className="mt-4" onClick={() => {
              const owner = currentOwner()
              if (owner) void open(owner)
            }}>
            Try again
          </Button>
        </Card>
      ) : status !== 'ready' ? (
        <p role="status" className="text-muted">
          Opening your notebooks…
        </p>
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <SegmentedTabs
              label="Library view"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'all', label: 'Notebooks', count: visible[0]!.length },
              {value:'favorites',label:'Favorites'},
                { value: 'archived', label: 'Archived', count: visible[1]!.length },
              ]}
            />
            <Select className="w-auto max-w-full" aria-label="Filter by course" value={course} onChange={e=>filter(e.target.value)}><option value="">All courses</option>{courses.map(c=><option key={c.id} value={c.id}>{c.code}</option>)}</Select>
            <div className="relative min-w-52 flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden="true" />
              <Input aria-label="Search notebooks" placeholder="Search titles and pages" className="pl-9" value={query} onChange={(e) => {found(new Set());setQuery(e.target.value)}} />
            </div>
          </div>
          {notice ? (
            <p role="status" className="mb-4 text-sm text-muted">
              {notice}
            </p>
          ) : null}
          {failure ? (
            <p role="alert" className="mb-4 text-sm text-bad">
              {failure}
            </p>
          ) : null}
          {shown.length === 0 ? (
            <Card>
              <EmptyNote>
                {query
                  ? 'No notebook matches that search.'
                  : tab === 'archived'
                    ? 'Nothing is archived.'
                    : tab==='favorites'?'Star a notebook to keep it here.':'No notebooks yet. Create one to start writing.'}
              </EmptyNote>
            </Card>
          ) : (
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map((d) => (
                <DocCard recent={recent?.id===d.id&&tab==='all'} key={d.id} doc={d} busy={busy} run={run} />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  )
}

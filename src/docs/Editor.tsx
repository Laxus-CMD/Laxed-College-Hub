import { ArrowLeft, ChevronDown, ChevronUp, Copy, Download, FileText, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { Button, IconButton } from '@/components/ui/Button'
import { Input } from '@/components/ui/Field'
import { Picker } from '@/components/ui/Menu'
import { cn } from '@/lib/cn'
import { closeDocument } from '@/lib/morph'
import { useUiStore } from '@/store/useUiStore'
import type { Db, DocMeta } from './db'
import { History, SPACINGS, TEMPLATES, pageSize, type Page, type Spacing, type Template } from './ink'
import { ERASER_RADIUS, HIGHLIGHTER_FACTOR, InkSurface, type InkControls, type Pen } from './InkSurface'
import { InkToolbar } from './InkToolbar'
import { DEFAULT_PEN, ERASER, MARKER, PEN, sizeOr, toRange } from './penDefaults'
import { PEN_ONLY, PEN_SEEN, keep, penOnly, read } from './boardPrefs'
import {Preview} from './Preview'
import {Bookmark,CheckCheck,ChevronLeft,ChevronRight,PanelLeft,SlidersHorizontal,Minimize2,Maximize2,Undo2,Redo2,Minus} from 'lucide-react'
import type {TextObject} from './objects'
import { PALM_MS, tick as tap } from './feel'
import './notebook.css'
import { loadDocument, addPage, duplicatePage, insertPage, insertPages, uid, movePage, removePage, savePage, setCurrentPage } from './pages'
import { describeError } from './errors'
import { PenRest } from './penRest'
import { useStorageHealth } from './useStorageHealth'
import { useWriterLock } from './useWriterLock'
import { ImageRefused, prepareImage, putAsset } from './assets'
import type { ChdocError as ChdocErrorType } from './chdoc'
import { downloadBlob, fileNameFor } from './download'
import { PdfRefused, readPdf } from './pdf'
import { renameDoc, setBookmarks } from './registry'

type Status = 'saved' | 'saving' | 'failed'

const PEN_KEY = 'college-hub.pen'
/** A stored size, if the tool can have it. */
const sizeFor = (tool: Pen['tool'], v: unknown) => (tool === 'highlighter' ? sizeOr(typeof v === 'number' ? v * HIGHLIGHTER_FACTOR : v, MARKER, 24) / HIGHLIGHTER_FACTOR : sizeOr(v, PEN, 3))
function readPen(): Pen {
  try {
    const v = JSON.parse(localStorage.getItem(PEN_KEY) ?? 'null') as Partial<Pen> | null
    const stylusOnly = penOnly(v?.stylusOnly === true)
    const ok = v && /^#[0-9a-f]{6}$/i.test(v.color ?? '') && ['pen', 'highlighter', 'eraser'].includes(v.tool as string)
    return ok ? { ...DEFAULT_PEN, ...v, size: sizeFor(v.tool!, v.size), radius: sizeOr((v.radius ?? ERASER_RADIUS) * 2, ERASER, ERASER_RADIUS * 2) / 2, stylusOnly } : { ...DEFAULT_PEN, stylusOnly }
  } catch {
    return { ...DEFAULT_PEN, stylusOnly: penOnly() }
  }
}
function savePen(p: Pen): void {
  try {
    localStorage.setItem(PEN_KEY, JSON.stringify(p))
  } catch {
    /* the choice just is not remembered */
  }
}

const SPACING_LABEL: Record<Spacing, string> = { compact: 'Compact', normal: 'Normal', wide: 'Wide' }

const TEMPLATE_LABEL: Record<Template, string> = {
  blank: 'Blank',
  lined: 'Lined',
  grid: 'Grid',
  dotted: 'Dotted',
  engineering: 'Engineering',
  cornell: 'Cornell',
}

/** Whether everything is saved. A stroke changes only this, not the whole editor around it. */
function SavedMark({ status, unsaved }: { status: Status; unsaved: Ref<(waiting: boolean) => void> }) {
  const [waiting, setWaiting] = useState(false)
  useImperativeHandle(unsaved, () => setWaiting, [])
  const saved = status === 'saved' && !waiting
  return (
    <div className="nb-saved" title={saved ? 'Saved on this device' : undefined}>
      {saved && <CheckCheck size={16} />}
      {status !== 'failed' && <span role="status">{saved ? 'Saved on this device' : 'Saving…'}</span>}
    </div>
  )
}

/**
 * The editor shell (subphase 3.2): title, page rail and page actions around one paper page. Drawing arrives in 3.3.
 *
 * Every change goes through `commit`, which runs one at a time. The status says "Saved on this device" only after the
 * database transaction completed, and "Not saved" with a retry when it did not, so it is never wrong in either direction.
 */
export function Editor({ db, owner, initialMeta, initialPages }: { db: Db; owner: string; initialMeta: DocMeta; initialPages: Page[] }) {
  const showToast = useUiStore((s) => s.showToast)
  const chain = useRef<Promise<unknown>>(Promise.resolve())
  const writer = useWriterLock(owner, initialMeta.id,chain)
  const [ready,enable] = useState(false)
  const [lockError,lockFailed]=useState(false)
  const versions=useRef(new Map(initialPages.map(p=>[p.id,p.rev])))
  const storage = useStorageHealth()
  // Until this tab knows it is the only writer, it only reads. A second tab never writes over the first.
  const readOnly = writer !== 'unsupported' && (writer !== 'writer'||!ready)
  const [meta, setMeta] = useState(initialMeta)
  const [pages, setPages] = useState(initialPages)
  const [status, setStatus] = useState<Status>('saved')
  const [problem, setProblem] = useState<string | null>(null)
  const [title, setTitle] = useState(initialMeta.title)
  const [pen, setPenState] = useState<Pen>(readPen)
  // One undo history per page, kept for as long as the notebook is open. `tick` re-renders when one changes.
  const [histories] = useState(() => new Map<string, History>())
  const [, tick] = useState(0)
  const [selected, setSelected] = useState(0)
  const [importing, setImporting] = useState(false)
  const [exporting, setExporting] = useState<'pdf' | 'backup' | null>(null)
  const controls = useRef<InkControls>(null)
  const latest = useRef(new Map<string, Page>())
  const queued = useRef(new Set<string>())
  /** Pages that are gone. What was still being written on one is not saved, but comes back with it if the delete is undone. */
  const deleted = useRef(new Set<string>())
  /** Says in the header, and only there, that something is not saved yet. */
  const unsaved = useRef<(waiting: boolean) => void>(null)
  /** A hand is on the page. */
  const busy = useRef(false)
  const setBusy = useCallback((on: boolean) => {
    busy.current = on
  }, [])
  /** Strokes that are on the page and in `latest`, but not yet in what React shows, nor on their way to the database. */
  const resting = useRef(new Set<string>())
  const [rest] = useState(() => new PenRest(300))
  const jobs=useRef<Array<()=>Promise<void>>>([])
  const running=useRef(false)
  const failed=useRef(false)
  useEffect(()=>{
    if(writer!=='writer')return
    let live=true
    void loadDocument(db,initialMeta.id).then(fresh=>{
      if(!live)return
      if(!fresh){lockFailed(true);return}
      versions.current=new Map(fresh.pages.map(p=>[p.id,p.rev]))
      setMeta(fresh.meta);setPages(fresh.pages);setTitle(fresh.meta.title);enable(true)
    }).catch(()=>{if(live)lockFailed(true)})
    return ()=>{live=false}
  },[writer,db,initialMeta.id])

  const index = Math.max(0, Math.min(meta.current, pages.length - 1))
  const page = pages[index]!
  // A page from a newer version, shown but never edited, so nothing here can damage it.
  const frozen = readOnly || !!page.locked
  // Landscape pages are wider, so they get more room on a large screen.
  const history = histories.get(page.id) ?? histories.set(page.id, new History()).get(page.id)!

  const setPen = (next: Pen) => {
    // Keep individual pen and marker settings across tool switches.
    try{
      const key='nb-preset-'+next.tool
      if(next.tool!==pen.tool&&['pen','highlighter'].includes(next.tool)){
        const saved=JSON.parse(localStorage.getItem(key)??'null')
        if(saved&&/^#[0-9a-f]{6}$/i.test(saved.color))next={...next,color:saved.color,size:sizeFor(next.tool,saved.size)}
        else if(next.tool==='highlighter')next={...next,color:'#f59e0b',size:6}
      }
      if(['pen','highlighter'].includes(next.tool))localStorage.setItem(key,JSON.stringify({size:next.size,color:next.color}))
    }catch{/*Preferences are optional.*/}
    setPenState(next)
    if (next.stylusOnly !== pen.stylusOnly) keep(PEN_ONLY, next.stylusOnly)
    // The other tools have no color or size of their own to come back to.
    if (['pen', 'highlighter', 'eraser'].includes(next.tool)) savePen(next)
  }
  /** The size of whatever is in hand, a step up or down. */
  const resize = (by: number) => {
    if (pen.tool === 'eraser') setPen({ ...pen, radius: toRange((pen.radius ?? ERASER_RADIUS) * 2 + by * 4, ERASER) / 2 })
    else if (pen.tool === 'highlighter') setPen({ ...pen, size: toRange(pen.size * HIGHLIGHTER_FACTOR + by * 2, MARKER) / HIGHLIGHTER_FACTOR })
    else if (pen.tool === 'pen') setPen({ ...pen, size: toRange(pen.size + by * 0.5, PEN) })
  }
  /** From the first time a real pen is used, a resting hand does not write. It can be turned off again. */
  const penSeen = () => {
    if (read<unknown>(PEN_SEEN, false) === true) return
    keep(PEN_SEEN, true)
    // Seen is not chosen: this stays the default until the student says otherwise.
    if (pen.stylusOnly || !penOnly()) return
    setPenState({ ...pen, stylusOnly: true })
    showToast({ message: 'Your pen writes and your fingers scroll.' })
  }

  // Keep the failing operation at the head. Later successes cannot clear its error.
  const channelRef=useRef<BroadcastChannel|null>(null)
  useEffect(()=>{
    if(typeof BroadcastChannel==='undefined')return
    const c=new BroadcastChannel('hub-notebooks')
    channelRef.current=c
    return ()=>{channelRef.current=null;c.close()}
  },[])
  const drain=useCallback(()=>{
    if(running.current)return chain.current
    running.current=true
    failed.current=false
    setStatus('saving')
    setProblem(null)
    chain.current=Promise.resolve().then(async()=>{
      try{
        while(jobs.current.length){
          await jobs.current[0]!()
          jobs.current.shift()
        }
        setStatus('saved')
        channelRef.current?.postMessage(owner)
      }catch(err){
        failed.current=true
        setProblem(describeError(err));setStatus('failed')
      }finally{running.current=false}
    })
    return chain.current
  },[owner])
  const commit=(job:()=>Promise<void>)=>{
    if(readOnly)return Promise.resolve(false)
    settle()
    jobs.current.push(job)
    if(failed.current)return Promise.resolve(false)
    return drain().then(()=>!failed.current)
  }
  const persist=async(next:Page)=>{
    await savePage(db,meta.id,next,Date.now(),versions.current.get(next.id)??0)
    versions.current.set(next.id,next.rev)
  }

  /** Shows and saves the strokes that were waiting for the pen to rest. Anything that reads the pages does this first. */
  const settle = () => {
    rest.cancel()
    const ids = [...resting.current]
    resting.current.clear()
    for (const id of ids) onInk(latest.current.get(id)!)
  }
  const settleLater = useRef(settle)
  /** Whether Undo was on when the editor last rendered. */
  const undoable = useRef(false)
  useLayoutEffect(() => {
    settleLater.current = settle
    undoable.current = history.canUndo
  })
  useEffect(() => {
    const hidden = () => document.visibilityState === 'hidden' && settleLater.current()
    const now = () => settleLater.current()
    const warn = (e: BeforeUnloadEvent) => {
      if (resting.current.size) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    window.addEventListener('pagehide', now)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('beforeunload', warn)
      window.removeEventListener('pagehide', now)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [])
  // Before the lock lets go, so the last stroke is on its way before another tab may write.
  useLayoutEffect(() => () => {
    controls.current?.finish()
    settleLater.current()
  }, [])

  /**
   * After a stroke, erase, undo or redo: show it now, and save the newest version of that page once. A stroke just
   * `drawn` is on the canvas already, so the rest of the screen and the database wait until the pen rests: the next letter
   * should not begin while they work.
   */
  const onInk = (next: Page, drawn = false) => {
    latest.current.set(next.id, next)
    if (deleted.current.has(next.id)) return
    if (drawn) {
      resting.current.add(next.id)
      // Undo has to be there to be pressed right after the first stroke.
      if (!undoable.current) tick((n) => n + 1)
      unsaved.current?.(true)
      rest.later(() => settleLater.current(), () => busy.current)
      return
    }
    resting.current.delete(next.id)
    unsaved.current?.(false)
    setPages((p) => p.map((x) => (x.id === next.id ? next : x)))
    tick((n) => n + 1)
    if (queued.current.has(next.id)) return // a save for this page is already waiting; it will read the newest copy
    queued.current.add(next.id)
    void commit(async () => {
      queued.current.delete(next.id)
      // Deleted while this waited: a save that can never work would hold up all the ones after it.
      if (deleted.current.has(next.id)) return
      await persist(latest.current.get(next.id)!)
    })
  }

  const addText = () => {
    if (!controls.current?.addText()) showToast({ message: 'This page already holds the most text boxes and pictures it can.' })
  }

  const addPicture = async (file: File) => {
    const target=page.id
    try {
      const img = await prepareImage(file)
      const asset = await putAsset(db, img.bytes, img.mime)
      if(sheet.current?.dataset.id!==target){showToast({message:'The page changed. Add the picture again.'});return}
      const alt = file.name.replace(/\.[^.]+$/, '').slice(0, 200)
      if (!controls.current?.addImage({ asset, width: img.width, height: img.height, alt })) showToast({ message: 'This page already holds the most text boxes and pictures it can.' })
    } catch (err) {
      showToast({ message: err instanceof ImageRefused ? err.message : 'That picture could not be added. Nothing was changed.' })
    }
  }

  /** A PDF becomes one notebook page per PDF page, inserted after the current page. */
  const importPdf = async (file: File) => {
    setImporting(true)
    try {
      const pdf = await readPdf(file)
      const asset = await putAsset(db, pdf.bytes, 'application/pdf')
      const added: Page[] = pdf.pages.map((bg) => ({ id: uid(), template: 'blank', strokes: [], rev: 0, background: { asset, ...bg } }))
      openPanel(null)
      const at = index + 1
      const ok=await commit(async () => {
        setMeta(await insertPages(db, meta.id, at, added))
        setPages((p) => [...p.slice(0, at), ...added, ...p.slice(at)])
      })
      if(ok)showToast({ message: `Added ${added.length} PDF ${added.length === 1 ? 'page' : 'pages'}.` })
    } catch (err) {
      showToast({ message: err instanceof PdfRefused ? err.message : 'That PDF could not be added. Nothing was changed.' })
    } finally {
      setImporting(false)
    }
  }

  /** Waits for every pending save first, so the file holds what is on screen. */
  const exportAs = async (kind: 'pdf' | 'backup') => {
    setExporting(kind)
    try {
      settle()
      await chain.current
      if(failed.current||jobs.current.length)return
      if (kind === 'pdf') {
        // Loaded only now: the PDF writer and the zip library are not needed to open or write in a notebook.
        const { exportPdf } = await import('./pdfExport')
        const r = await exportPdf(db, meta.id)
        downloadBlob(r.blob, fileNameFor(meta.title, 'pdf'))
        showToast({ message: r.warnings.length ? `PDF downloaded. ${r.warnings.join(' ')}` : 'PDF downloaded.' })
      } else {
        const { exportChdoc } = await import('./chdoc')
        downloadBlob(await exportChdoc(db, meta.id, __APP_VERSION__), fileNameFor(meta.title, 'chdoc'))
        showToast({ message: 'Backup downloaded. Keep it somewhere safe: it holds the whole notebook.' })
      }
    } catch (err) {
      showToast({ message: (err as ChdocErrorType)?.name === 'ChdocError' ? (err as Error).message : 'The file could not be made. Nothing was changed.' })
    } finally {
      setExporting(null)
    }
  }

  const goTo = (i: number) => {
    if (i < 0 || i >= pages.length || i === index) return
    settle()
    setMeta((m) => ({ ...m, current: i }))
    if (!readOnly) void commit(() => setCurrentPage(db, meta.id, i))
  }

  const add = () =>
    commit(async () => {
      const r = await addPage(db, meta.id, index + 1, page)
      versions.current.set(r.page.id,r.page.rev)
      setMeta(r.meta)
      setPages((p) => [...p.slice(0, index + 1), r.page, ...p.slice(index + 1)])
    })

  const duplicate = () =>
    commit(async () => {
      const r = await duplicatePage(db, meta.id, page, index + 1)
      versions.current.set(r.page.id,r.page.rev)
      setMeta(r.meta)
      setPages((p) => [...p.slice(0, index + 1), r.page, ...p.slice(index + 1)])
    })

  const move = (to: number) =>
    commit(async () => {
      if (to < 0 || to >= pages.length) return
      const next = await movePage(db, meta.id, index, to)
      setMeta(next)
      setPages((p) => {
        const a = p.slice()
        const [m] = a.splice(index, 1)
        a.splice(to, 0, m!)
        return a
      })
    })

  const remove = () => {
    const gone = page
    const at = index
    void commit(async () => {
      const left = await removePage(db, meta.id, gone.id)
      deleted.current.add(gone.id)
      if (resting.current.delete(gone.id) && !resting.current.size) unsaved.current?.(false)
      setMeta(left)
      setPages((p) => p.filter((x) => x.id !== gone.id))
      showToast({
        message: `Page ${at + 1} deleted.`,
        undo: () =>
          void commit(async () => {
            const back = latest.current.get(gone.id) ?? gone
            setMeta(await insertPage(db, meta.id, at, back))
            versions.current.set(back.id, back.rev)
            deleted.current.delete(back.id)
            setPages((p) => [...p.slice(0, at), back, ...p.slice(at)])
          }),
      })
    })
  }

  const setPaper=(change:Partial<Pick<Page,'spacing'|'landscape'|'template'>>)=>{
   const base=latest.current.get(page.id)??page
   onInk({...base,...change,rev:base.rev+1})
  }
  const setTemplate=(template:Template)=>setPaper({template})

  const rename = () => {
    if(readOnly)return
    const wanted = title
    if (wanted.trim() === meta.title) return setTitle(meta.title)
    void commit(async () => {
      const next = await renameDoc(db, meta.id, wanted)
      if (!next) throw new Error('This notebook is no longer on this device.')
      setMeta((m) => ({ ...m, title: next.title, updatedAt: next.updatedAt }))
      setTitle(next.title)
    })
  }

  const [continuous,readContinuously]=useState(false)
  const [rail,toggleRail]=useState(()=>typeof matchMedia==='undefined'||!matchMedia('(max-width: 850px)').matches)
  const [panel,openPanel]=useState<'page'|'export'|null>(null)
  const [zoom,setZoom]=useState(1)
  const [text,setText]=useState<TextObject>()
  const [query,search]=useState('')
  const [focusMode,focus]=useState(false)
  const sheet=useRef<HTMLDivElement>(null)
  const scroll=useRef<HTMLElement>(null)
  const menu=useRef<HTMLDivElement>(null)
  const railRef=useRef<HTMLElement>(null)
  const size=pageSize(page)
  const pinch=useRef<{distance:number;zoom:number;x:number;y:number}|null>(null)
  /** When a pen was last on the page; infinite while it still is. Its hand neither pinches nor taps. */
  const penAt=useRef(-Infinity)
  const palm=()=>performance.now()-penAt.current<PALM_MS
  // Wherever it lifts: over the tools, off the page, or after the page it was on has gone.
  useEffect(()=>{
    const lifted=(e:PointerEvent)=>{if(e.pointerType==='pen')penAt.current=performance.now()}
    window.addEventListener('pointerup',lifted,true);window.addEventListener('pointercancel',lifted,true)
    return()=>{window.removeEventListener('pointerup',lifted,true);window.removeEventListener('pointercancel',lifted,true)}
  },[])
  /** Two fingers that came down together: a quick tap with them takes the last change back. */
  const pair=useRef<{at:number;x:number;y:number;far:number}|null>(null)
  const zoomTo=(z:number)=>setZoom(Math.max(.4,Math.min(4,z)))
  // Ctrl and the wheel, or a trackpad pinch, zoom the page about the pointer instead of the whole app.
  const onWheel=useEffectEvent((e:WheelEvent)=>{
    const s=scroll.current
    if(!s||!(e.ctrlKey||e.metaKey))return
    e.preventDefault()
    const z=Math.max(.4,Math.min(4,zoom*Math.exp(-Math.max(-60,Math.min(60,e.deltaY))*.005)))
    const r=s.getBoundingClientRect()
    const [x,y]=[e.clientX-r.left,e.clientY-r.top]
    const [left,top]=[(s.scrollLeft+x)*z/zoom-x,(s.scrollTop+y)*z/zoom-y]
    flushSync(()=>setZoom(z))
    s.scrollLeft=left;s.scrollTop=top
  })
  useEffect(()=>{
    const s=scroll.current
    const wheel=(e:WheelEvent)=>onWheel(e)
    // React listens passively, and then the browser would zoom everything.
    s?.addEventListener('wheel',wheel,{passive:false})
    return ()=>s?.removeEventListener('wheel',wheel)
  },[])
  const fit=(height:boolean)=>{
    const s=scroll.current
    if(!s)return
    const width=Math.min(s.clientWidth-32,size.w)
    zoomTo(height?Math.min(1,((s.clientHeight-106)*size.w)/(size.h*width)):1)
  }
  useEffect(()=>{
    if(!panel)return
    const dismiss=(e:PointerEvent)=>{const t=e.target as Element;if(!menu.current?.contains(t)&&!t.closest('[role=menu]'))openPanel(null)}
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape')openPanel(null)}
    document.addEventListener('pointerdown',dismiss)
    document.addEventListener('keydown',key)
    return ()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',key)}
  },[panel])
  useEffect(()=>{
    if(scroll.current){scroll.current.scrollTop=0;scroll.current.scrollLeft=0}
    const rail=railRef.current
    const current=rail?.querySelector<HTMLElement>('[aria-current=page]')
    if(rail&&current)rail.scrollTop=current.offsetTop-rail.clientHeight/2+current.offsetHeight/2
    if(continuous&&scroll.current){
      const target=Array.from(scroll.current.querySelectorAll<HTMLElement>('[data-page]')).find(el=>el.dataset.page===page.id)
      if(target)scroll.current.scrollTop=target.offsetTop
    }
  },[page.id,rail,continuous])
  useEffect(()=>{
    if(!text||!scroll.current||!sheet.current)return
    const el=sheet.current.querySelector('textarea:focus')
    if(!el)return
    if(el.getBoundingClientRect().width&&parseFloat(getComputedStyle(el).fontSize)<16)zoomTo(zoom*16/parseFloat(getComputedStyle(el).fontSize))
    const frame=requestAnimationFrame(()=>el.scrollIntoView?.({block:'nearest',inline:'nearest'}))
    return ()=>cancelAnimationFrame(frame)
  },[text,zoom])
  const choose=(i:number)=>{
    goTo(i);openPanel(null)
    if(typeof matchMedia!=='undefined'&&matchMedia('(max-width:850px)').matches)toggleRail(false)
  }
  const turn=(i:number)=>{if(i>=0&&i<pages.length)choose(i)}
  const hit=(p:Page,i:number)=>!query.trim()||String(i+1)===query.trim()||p.background?.text?.toLowerCase().includes(query.toLowerCase().trim())||p.objects?.some(o=>(o.kind==='text'?o.text:o.alt).toLowerCase().includes(query.toLowerCase().trim()))
  const [paperTone,tone]=useState(()=>{try{return localStorage.getItem('nb-paper')??'white'}catch{return 'white'}})
  const bookmarks=meta.bookmarks??[]
  const [stars,onlyStars]=useState(false)
  // Bookmarks used to live in this browser's settings, where a backup could not see them. Bring them over once.
  useEffect(()=>{
    if(readOnly||meta.bookmarks)return
    const key='nb-stars-'+owner+meta.id
    let old:unknown
    try{old=JSON.parse(localStorage.getItem(key)??'null')}catch{return}
    if(!Array.isArray(old))return
    const ids=old.filter((id):id is string=>typeof id==='string')
    void setBookmarks(db,meta.id,ids).then(saved=>{
      if(!saved)return
      setMeta(m=>m.bookmarks?m:{...m,bookmarks:ids})
      localStorage.removeItem(key)
    }).catch(()=>{/* Still in the old place; the next visit tries again. */})
  },[readOnly,meta.bookmarks,meta.id,owner,db])
  const bookmark=()=>{
    const next=bookmarks.includes(page.id)?bookmarks.filter(id=>id!==page.id):[...bookmarks,page.id]
    setMeta(m=>({...m,bookmarks:next}))
    void commit(async()=>{if(!await setBookmarks(db,meta.id,next))throw new Error('This notebook is no longer on this device.')})
  }
  // Page Up and Page Down turn pages, except while typing in a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      settle()
      if(e.key==='Escape'){focus(false);if(typeof matchMedia!=='undefined'&&matchMedia('(max-width:850px)').matches)toggleRail(false)}
      if ((e.target as HTMLElement | null)?.matches('input, textarea, select, [contenteditable]')) return
      if(!frozen&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
         const shortcuts={p:'pen',h:'highlighter',e:'eraser',v:'select',t:'objects',m:'move'} as const
         const tool=shortcuts[e.key.toLowerCase() as keyof typeof shortcuts]
         if(tool){setPen({...pen,tool});return}
         if(e.key==='['||e.key===']'){resize(e.key===']'?1:-1);return}
      }
      if(frozen && !['PageUp','PageDown'].includes(e.key))return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) controls.current?.redo()
        else controls.current?.undo()
      }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') controls.current?.redo()
      else if (e.altKey || e.metaKey || e.ctrlKey) return
      else if (e.key === 'Delete' || e.key === 'Backspace') controls.current?.deleteSelection()
      else if (e.key === 'Escape') controls.current?.clearSelection()
      else if (e.key === 'PageDown') goTo(index + 1)
      else if (e.key === 'PageUp') goTo(index - 1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })


  // Closing the tab while a change is being written is the one thing a student can do to lose it.
  useEffect(() => {
    if (status === 'saved') return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [status])

  return (
    <div onPointerDownCapture={e=>{if(resting.current.size&&!(e.target as Element).closest('.nb-paper'))flushSync(settle)}} className={cn('nb-shell',rail&&!focusMode&&'nb-expanded',focusMode&&'nb-focus')} data-tone={paperTone}>
      <header className="nb-header">
        <IconButton label="Back to notes" onClick={async () => {settle();await chain.current;if(!failed.current&&!jobs.current.length)closeDocument(meta.id)}}>
          <ArrowLeft className="size-4" aria-hidden="true" />
        </IconButton>
        
        <span className="nb-rule"/>
        <Input
          aria-label="Notebook title" readOnly={readOnly}
          value={title}
          maxLength={120}
          className="h-9 max-w-xs min-w-0 flex-1 border-transparent bg-transparent font-semibold hover:bg-fill focus:bg-surface"
          onChange={(e) => setTitle(e.target.value)}
          onBlur={rename}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') setTitle(meta.title)
          }}
        />
        
        <SavedMark status={status} unsaved={unsaved}/>
        <div className="nb-row nb-mobile">
        <IconButton label="Undo edit" disabled={frozen||!history.canUndo} onClick={()=>controls.current?.undo()}><Undo2 size={18}/></IconButton>
        <IconButton label="Redo edit" disabled={frozen||!history.canRedo} onClick={()=>controls.current?.redo()}><Redo2 size={18}/></IconButton>
        </div>
        <div ref={menu} className="nb-menus">
        <div className="nb-strip">
          <Button size="sm" variant="subtle" aria-expanded={rail&&!focusMode} onClick={()=>{focus(false);toggleRail(!rail||focusMode)}}><PanelLeft size={16}/><span>Page {index+1} of {pages.length}</span></Button>
          <IconButton label="Previous page" disabled={index===0} onClick={()=>turn(index-1)}><ChevronLeft size={17}/></IconButton>
          <IconButton label="Next page" disabled={index===pages.length-1} onClick={()=>turn(index+1)}><ChevronRight size={17}/></IconButton>
          <IconButton label="Bookmark page" aria-pressed={bookmarks.includes(page.id)} onClick={bookmark}><Bookmark size={16} fill={bookmarks.includes(page.id)?'currentColor':'none'}/></IconButton>
          <span className="nb-rule"/>
          <Button size="sm" disabled={readOnly||importing||status==='failed'} onClick={()=>void add()}><Plus size={16}/>Add page</Button>
          <IconButton label="Page settings" aria-expanded={panel==='page'} onClick={()=>openPanel(panel==='page'?null:'page')}><SlidersHorizontal size={17}/></IconButton>
        </div>
        <IconButton label={focusMode?'Exit focus':'Focus on page'} className="nb-desktop" onClick={()=>focus(!focusMode)}>{focusMode?<Minimize2 size={17}/>:<Maximize2 size={17}/>}</IconButton>
        <Button className="nb-share" variant="primary" size="sm" aria-label="Export and backup" aria-expanded={panel==='export'} onClick={()=>openPanel(panel==='export'?null:'export')}><Download size={16}/><span>Export</span></Button>
        <div className={cn("nb-menu",panel==='export'&&"is-open")}>
          <Button size="sm" disabled={exporting !== null||status==='failed'} onClick={() => void exportAs('pdf')}>
            <Download className="size-4" aria-hidden="true" />
            {exporting === 'pdf' ? 'Making PDF…' : 'Export PDF'}
          </Button>
          <Button size="sm" variant="subtle" disabled={exporting !== null||status==='failed'} onClick={() => void exportAs('backup')}>
            {exporting === 'backup' ? 'Making backup…' : 'Backup'}
          </Button>
        
        </div>
        <div className={cn("nb-menu nb-settings",panel==='page'&&"is-open")}>
          <strong>Page settings</strong>
          <div role="toolbar" aria-label="Page actions" inert={readOnly||undefined} className="nb-row">
          <Button size="sm" disabled={!!page.locked} onClick={() => {openPanel(null);void duplicate()}}>
              <Copy className="size-4" aria-hidden="true" />
              Duplicate
            </Button>
            <label className="motion-press inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-fill px-3 text-[13px] font-medium text-ink hover:bg-fill-strong pointer-coarse:h-9 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent-fill">
              <FileText className="size-4" aria-hidden="true" />
              {importing ? 'Importing…' : 'Import PDF'}
              <input
                type="file"
                accept="application/pdf"
                className="sr-only"
                aria-label="Import PDF"
                disabled={importing}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void importPdf(f)
                }}
              />
            </label>
            <IconButton label="Move page up" disabled={index === 0} onClick={() => void move(index - 1)}>
              <ChevronUp className="size-4" aria-hidden="true" />
            </IconButton>
            <IconButton label="Move page down" disabled={index === pages.length - 1} onClick={() => void move(index + 1)}>
              <ChevronDown className="size-4" aria-hidden="true" />
            </IconButton>
            <Picker label="Paper" className="w-36" value={page.template} disabled={!!page.background || !!page.locked} options={TEMPLATES.map((t) => ({ value: t, label: TEMPLATE_LABEL[t] }))} onChange={(t) => void setTemplate(t)} />
            <Picker label="Line spacing" className="w-32" value={page.spacing ?? 'normal'} disabled={!!page.background || !!page.locked} options={SPACINGS.map((s) => ({ value: s, label: SPACING_LABEL[s] }))} onChange={(spacing) => void setPaper({ spacing })} />
            <Button
              size="sm"
              disabled={page.strokes.length > 0 || !!page.objects?.length || !!page.background || !!page.locked}
              title={page.background ? 'A PDF page keeps its own shape' : page.strokes.length ? 'Turn the page before writing on it: ink cannot be rotated with the paper' : undefined}
              onClick={() => void setPaper({ landscape: !page.landscape })}
            >
              {page.landscape ? 'Portrait' : 'Landscape'}
            </Button>
            <IconButton label="Delete page" className="ml-auto" disabled={pages.length === 1 || !!page.locked} title={page.locked ? 'This page is kept untouched' : undefined} onClick={()=>{openPanel(null);remove()}}>
              <Trash2 className="size-4" aria-hidden="true" />
            </IconButton>
          
          </div>
          <div className="nb-row">
          <span>Paper tint</span>
          {['white','warm','cool'].map(t=><button key={t} className="nb-tone" aria-label={t+' paper'} data-color={t} aria-pressed={paperTone===t} onClick={()=>{tone(t);try{localStorage.setItem('nb-paper',t)}catch{/*Session only*/}}}/>)}
          </div>
          <Button size="sm" onClick={()=>{readContinuously(!continuous);openPanel(null)}}>{continuous?'Edit page':'Continuous reading'}</Button>
          <Button size="sm" onClick={()=>{fit(true);openPanel(null)}}>Fit page</Button>
          <Button size="sm" onClick={()=>{fit(false);openPanel(null)}}>Fit width</Button>
        </div>
        </div>
      </header>
      {status==='failed'&&<div className="nb-warning" role="alert">Not saved: {problem??'try again'} <Button size="sm" variant="danger" onClick={()=>void drain()}>Try again</Button></div>}
      {lockError&&<p role="alert">Could not reload this notebook. Reopen it to continue.</p>}
      {writer === 'reader' ? (
        <p role="status" className="border-b border-line bg-fill px-5 py-2 text-[13px]">
          This notebook is open in another tab, so it is read-only here. Close the other tab and this one becomes editable.
        </p>
      ) : null}
      {writer === 'unsupported' ? (
        <p role="status" className="border-b border-line bg-fill px-5 py-2 text-[13px]">
          This browser cannot tell whether this notebook is open in another tab. Keep it open in one tab at a time.
        </p>
      ) : null}
      {page.locked ? (
        <p role="alert" className="border-b border-line bg-fill px-5 py-2 text-[13px]">
          This page was made by a newer version of College Hub. It is kept exactly as it is and cannot be edited here. Update the app to open it.
        </p>
      ) : null}
      {storage.low ? (
        <p role="alert" className="border-b border-line bg-fill px-5 py-2 text-[13px] text-bad">
          This device is almost out of space for notebooks. Download a backup and free some space so your writing keeps saving.
        </p>
      ) : null}

      
      <div className="nb-work">
        {rail&&!focusMode&&<button className="nb-scrim" aria-label="Close pages" onClick={()=>toggleRail(false)}/>}
        <nav ref={railRef} aria-label="Pages" className="nb-rail">
          <div className="nb-filter">
            <input placeholder="Find page" aria-label="Search pages" value={query} onChange={e=>search(e.target.value)}/>
            <IconButton label="Bookmarks" aria-pressed={stars} onClick={()=>onlyStars(!stars)}><Bookmark size={15}/></IconButton>
          </div>
          {pages.map((p,i)=>hit(p,i)&&(!stars||bookmarks.includes(p.id))&&
            <button key={p.id} className="nb-thumb" onClick={()=>choose(i)} aria-label={`Page ${i+1}, ${TEMPLATE_LABEL[p.template]}`} aria-current={i===index?'page':undefined}>
              <Preview page={p} db={db}/>
              <span>{bookmarks.includes(p.id)&&<Bookmark size={11} fill="currentColor"/>}{i+1}</span>
            </button>
          )}
          {!pages.some((p,i)=>hit(p,i)&&(!stars||bookmarks.includes(p.id)))&&<p className="text-sm text-muted">No matching pages</p>}
        </nav>
        <div className="nb-stage">
          <main ref={scroll} className="nb-scroll"
           onPointerDownCapture={e=>{if(e.pointerType==='pen'){penAt.current=Infinity;pair.current=null;pinch.current=null}}}
           onTouchStart={e=>{
             if(palm()){pair.current=null;pinch.current=null;return}
             const a=e.touches[0],b=e.touches[1]
             if(a&&b&&e.touches.length===2)pair.current={at:performance.now(),x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2,far:0};else pair.current=null
             if(a&&b)pinch.current={distance:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY),zoom,x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2}
           }}
           onTouchMove={e=>{
             const a=e.touches[0],b=e.touches[1],p=pinch.current
             if(!a||!b||!p||!p.distance)return
             const x=(a.clientX+b.clientX)/2,y=(a.clientY+b.clientY)/2
             if(pair.current)pair.current.far=Math.max(pair.current.far,Math.hypot(x-pair.current.x,y-pair.current.y)+Math.abs(Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)-p.distance))
             const s=e.currentTarget
             const z=Math.max(.4,Math.min(4,p.zoom*Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)/p.distance))
             const rect=s.getBoundingClientRect()
             const left=(s.scrollLeft+p.x-rect.left)*z/zoom-x+rect.left,top=(s.scrollTop+p.y-rect.top)*z/zoom-y+rect.top
             zoomTo(z);p.x=x;p.y=y
             requestAnimationFrame(()=>{s.scrollLeft=left;s.scrollTop=top})
           }}
           onTouchEnd={()=>{
             const p=pair.current
             if(p&&!frozen&&!continuous&&p.far<12&&performance.now()-p.at<260){controls.current?.undo();tap()}
             pair.current=null;pinch.current=null
           }}>
            {continuous?<div className="nb-reading" style={{width:'min('+zoom*100+'%, '+size.w*zoom+'px)'}}>{pages.map((item,i)=><button type="button" key={item.id} data-page={item.id} aria-label={'Edit page '+(i+1)} onClick={()=>{choose(i);readContinuously(false)}}><Preview db={db} page={item}/></button>)}</div>:<div ref={sheet} data-id={page.id} className="nb-paper" style={{width:'min('+zoom*100+'%, '+size.w*zoom+'px)'}} inert={frozen||undefined}>
             <InkSurface key={page.id} db={db} page={page} history={history} pen={pen} onCommit={onInk} onBusy={setBusy} controls={controls} onSelect={setSelected} onText={setText} onPen={penSeen}/>
            </div>}
          </main>
          <div hidden={continuous} className="nb-toolwrap" inert={frozen||undefined}>
            <InkToolbar pen={pen} text={text} onPen={setPen} canUndo={history.canUndo} canRedo={history.canRedo} selected={selected} act={run=>{if(controls.current)run(controls.current)}} onAddText={addText} onAddPicture={(f) => void addPicture(f)} />
          </div>
          {continuous&&<Button className="nb-exit" onClick={()=>readContinuously(false)}>Edit page</Button>}<div className="nb-zoom nb-row">
           <IconButton label="Zoom out" onClick={()=>zoomTo(zoom-.2)}><Minus size={15}/></IconButton>
           <button title="Fit width" onClick={()=>fit(false)}>{Math.round(zoom*100)}%</button>
           <IconButton label="Zoom in" onClick={()=>zoomTo(zoom+.2)}><Plus size={15}/></IconButton>
          </div>
        </div>
      </div>
    </div>
  )
}

import {memo,useEffect,useRef,useState} from 'react'
import type {Db} from './db'
import {decodePage,pageSize,type Page} from './ink'
import {PaperCanvas} from './PaperCanvas'
import {PdfPageCanvas} from './PdfPageCanvas'
import {paintAll} from './render'
import {useAssetUrls} from './useAssetUrls'

function Layers({page,db}:{page:Page;db:Db}){
 const ink=useRef<HTMLCanvasElement>(null)
 const urls=useAssetUrls(db,page.objects)
 const {w,h}=pageSize(page)
 useEffect(()=>{
 const c=ink.current
 if(!c||!page.strokes.length)return
 c.width=240;c.height=Math.round(240*h/w)
 const ctx=c.getContext('2d')
 if(ctx)paintAll(ctx,page.strokes,w,h)
 },[page,w,h])
 return <>
 {page.background?<PdfPageCanvas db={db} bg={page.background} className="absolute inset-0 size-full"/>:<PaperCanvas page={page} dark={false} width={120} className="absolute inset-0 size-full"/>}
 {page.objects?.map(o=>{
 const style={position:'absolute' as const,left:o.x/w*100+'%',top:o.y/h*100+'%',width:o.w/w*100+'%'}
 return o.kind==='image'?<img key={o.id} src={urls[o.asset]} alt="" style={{...style,height:o.h/h*100+'%'}}/>:<span key={o.id} style={{...style,fontSize:o.size/w*100+'cqw',color:o.color,fontWeight:o.bold?700:400,fontStyle:o.italic?'italic':'normal',textAlign:o.align}} className="whitespace-pre-wrap break-words leading-[1.25]">{o.text}</span>
 })}
 <canvas ref={ink} className="absolute inset-0 size-full"/>
 </>
}

export const Preview=memo(function Preview({db,page,docId,pageId}:{db:Db;page?:Page;docId?:string;pageId?:string}){
 const box=useRef<HTMLSpanElement>(null)
 const [visible,show]=useState(false)
 const [stored,set]=useState<Page>()
 useEffect(()=>{
 if(!box.current||typeof IntersectionObserver==='undefined')return
 const io=new IntersectionObserver(([entry])=>show(!!entry?.isIntersecting),{rootMargin:'160px'})
 io.observe(box.current)
 return ()=>io.disconnect()
 },[])
 useEffect(()=>{
 if(!visible||page||!docId||!pageId)return
 let alive=true
 void db.get('pages',[docId,pageId]).then(row=>{if(alive&&row)set(decodePage(row.data))}).catch(()=>{})
 return ()=>{alive=false}
 },[visible,page,db,docId,pageId])
 const current=page??(stored?.id===pageId?stored:undefined)
 const {w,h}=current?pageSize(current):{w:820,h:1060}
 return <span ref={box} className="nb-preview" aria-hidden="true" style={{aspectRatio:w/h}}>{visible&&current&&<Layers page={current} db={db}/>}</span>
})

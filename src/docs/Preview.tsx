import {memo,useEffect,useMemo,useRef,useState} from 'react'
import {STICKY_PAD,heightOf,sheetOf} from './board'
import type {Db} from './db'
import {decodePage,pageSize,type Page} from './ink'
import {PaperCanvas} from './PaperCanvas'
import {PdfPageCanvas} from './PdfPageCanvas'
import {paintAll} from './render'
import {useAssetUrls} from './useAssetUrls'

function Layers({page,db,sharp}:{page:Page;db:Db;sharp?:boolean}){
 const ink=useRef<HTMLCanvasElement>(null)
 const urls=useAssetUrls(db,page.objects)
 const {w,h}=pageSize(page)
 useEffect(()=>{
 const c=ink.current
 if(!c||!page.strokes.length)return
 c.width=sharp?560:240;c.height=Math.round(c.width*h/w)
 const ctx=c.getContext('2d')
 if(ctx)paintAll(ctx,page.strokes,w,h)
 },[page,w,h,sharp])
 return <>
 {page.background?<PdfPageCanvas db={db} bg={page.background} className="absolute inset-0 size-full"/>:<PaperCanvas page={page} dark={false} width={sharp?280:120} className="absolute inset-0 size-full"/>}
 {page.objects?.map(o=>{
 const style={position:'absolute' as const,left:o.x/w*100+'%',top:o.y/h*100+'%',width:o.w/w*100+'%'}
 return o.kind==='image'?<img key={o.id} src={urls[o.asset]} alt="" style={{...style,height:o.h/h*100+'%'}}/>:<span key={o.id} style={{...style,...(o.fill?{background:o.fill,minHeight:heightOf(o)/h*100+'%',padding:STICKY_PAD/w*100+'cqw',borderRadius:'.6cqw'}:{}),fontSize:o.size/w*100+'cqw',color:o.color,fontWeight:o.bold?700:400,fontStyle:o.italic?'italic':'normal',textAlign:o.align}} className="whitespace-pre-wrap break-words leading-[1.25]">{o.text}</span>
 })}
 <canvas ref={ink} className="absolute inset-0 size-full"/>
 </>
}

export const Preview=memo(function Preview({db,page,docId,pageId,sharp}:{db:Db;page?:Page;docId?:string;pageId?:string;/** Drawn large enough to be looked at, not only recognised. */sharp?:boolean}){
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
 const own=page??(stored?.id===pageId?stored:undefined)
 const current=useMemo(()=>own?.board?sheetOf(own):own,[own])
 const {w,h}=current?pageSize(current):{w:820,h:1060}
 return <span ref={box} className="nb-preview" aria-hidden="true" style={{aspectRatio:w/h}}>{visible&&current&&<Layers page={current} db={db} sharp={sharp}/>}</span>
})

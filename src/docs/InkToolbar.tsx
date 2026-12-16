import { AlignCenter,AlignLeft,AlignRight,Bold,Italic,Underline,List,ListOrdered, Eraser, Hand, Highlighter, ImagePlus, LassoSelect, PenLine, Redo2, Trash2, Type, Undo2, SlidersHorizontal, PenTool } from 'lucide-react'
import { useEffect,useRef,useState } from 'react'
import { Button, IconButton } from '@/components/ui/Button'
import { Picker } from '@/components/ui/Menu'
import type { Tool } from './ink'
import type { Pen,InkControls } from './InkSurface'
import type {TextObject} from './objects'
import { COLORS, SIZES } from './penDefaults'

const tools:{tool:Tool;label:string;icon:typeof PenLine}[]=[
 {tool:'pen',label:'Pen',icon:PenLine},{tool:'highlighter',label:'Highlighter',icon:Highlighter},
 {tool:'eraser',label:'Eraser',icon:Eraser},{tool:'lasso',label:'Select',icon:LassoSelect},
 {tool:'objects',label:'Text and pictures',icon:Type},{tool:'move',label:'Move',icon:Hand}
]
type Props={pen:Pen;onPen:(pen:Pen)=>void;canUndo:boolean;canRedo:boolean;onUndo:()=>void;onRedo:()=>void;selected:number;onDeleteSelection:()=>void;onAddText:()=>void;onAddPicture:(file:File)=>void;text?:TextObject;format:InkControls['format']}

export function InkToolbar({pen,onPen,canUndo,canRedo,onUndo,onRedo,selected,onDeleteSelection,onAddText,onAddPicture,text,format}:Props){
 const [settings,setSettings]=useState(false)
 const [recent,remember]=useState<string[]>(()=>{try{return JSON.parse(localStorage.getItem('notebook-colors')??'[]').filter((v:unknown)=>typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v)).slice(0,3)}catch{return []}})
 const ref=useRef<HTMLDivElement>(null)
 const set=(patch:Partial<Pen>)=>onPen({...pen,...patch})
 const color=(value:string)=>{
   if(text)format({color:value})
   set({color:value})
   if(!COLORS.some(c=>c.value===value)){
    const next=[value,...recent.filter(c=>c!==value)].slice(0,3)
    remember(next);try{localStorage.setItem('notebook-colors',JSON.stringify(next))}catch{/*Device preferences are optional.*/}
   }
 }
 useEffect(()=>{
  const dismiss=(e:PointerEvent)=>{const t=e.target as Element;if(!ref.current?.contains(t)&&!t.closest('[role=menu]'))setSettings(false)}
  const esc=(e:KeyboardEvent)=>{if(e.key==='Escape')setSettings(false)}
  document.addEventListener('pointerdown',dismiss);document.addEventListener('keydown',esc)
  return ()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',esc)}
 },[])
 return <div ref={ref} className="nb-dock" role="toolbar" aria-label="Drawing tools" onKeyDown={e=>{
 if(!['ArrowRight','ArrowLeft'].includes(e.key)||!(e.target instanceof HTMLButtonElement))return
 const list=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')).filter(b=>b.offsetWidth)
 e.preventDefault();list[(list.indexOf(e.target)+(e.key==='ArrowRight'?1:-1)+list.length)%list.length]?.focus()
 }}>
 <div className="nb-row nb-tools">
 {tools.map(({tool,label,icon:Icon})=><IconButton key={tool} label={label} aria-pressed={pen.tool===tool} onClick={()=>{setSettings(pen.tool===tool&&!settings);set({tool})}}><Icon size={18}/></IconButton>)}
 <span className="nb-divider"/>
 <IconButton label="Tool settings" aria-expanded={settings} onClick={()=>setSettings(!settings)}><SlidersHorizontal size={17}/></IconButton>
 <div className="nb-desktop nb-row">
 <IconButton label="Undo" disabled={!canUndo} onClick={onUndo}><Undo2 size={17}/></IconButton>
 <IconButton label="Redo" disabled={!canRedo} onClick={onRedo}><Redo2 size={17}/></IconButton>
 </div>
 </div>
 {pen.tool==='objects'||pen.tool==='lasso'&&selected?<div className="nb-row nb-object">
 {pen.tool==='objects'&&<>
 <Button variant="subtle" size="sm" onClick={onAddText}><Type size={16}/>Add text</Button>
 <label className="nb-file"><ImagePlus size={16}/>Add picture<input aria-label="Add picture" className="sr-only" type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)onAddPicture(f)}}/></label>
 </>}
 {text&&<Button size="sm" onClick={()=>setSettings(!settings)}>Aa</Button>}
 <IconButton label="Delete selection" disabled={!selected} onClick={onDeleteSelection}><Trash2 size={16}/></IconButton>
 </div>:null}
 <div className={'nb-options nb-row '+(settings?'is-open':'')} onMouseDown={e=>{if(e.target instanceof Element&&e.target.closest('button'))e.preventDefault()}}>
 {text&&<div className="nb-row nb-format">
 <Picker label="Font size" value={text.size} options={[14,18,20,24,28,32,40,48,60].map(x=>({value:x,label:String(x)}))} onChange={size=>format({size})}/>
 {([['bold',Bold],['italic',Italic],['underline',Underline]] as const).map(([key,Icon])=><IconButton key={key} label={key} aria-pressed={!!text[key]} onClick={()=>format({[key]:!text[key]})}><Icon size={16}/></IconButton>)}
 {([['left',AlignLeft],['center',AlignCenter],['right',AlignRight]] as const).map(([align,Icon])=><IconButton key={align} label={'Align '+align} aria-pressed={(text.align??'left')===align} onClick={()=>format({align})}><Icon size={16}/></IconButton>)}
 {[List,ListOrdered].map((Icon,i)=><IconButton key={i} label={i?'Numbered list':'Bullets'} onClick={()=>{const lines=text.text.split('\n');const clear=lines.every(l=>i?/^\d+\. /.test(l):l.startsWith('• '));format({text:lines.map((l,n)=>(clear?'':i?n+1+'. ':'• ')+l.replace(/^(?:• |\d+\. )/,'')).join('\n').slice(0,5000)})}}><Icon size={16}/></IconButton>)}
 </div>}
 {(text||pen.tool==='pen'||pen.tool==='highlighter')&&<div role="group" aria-label="Colour" className="nb-row">
 {[...COLORS,...recent.map(value=>({value,name:value}))].map(c=><button key={c.value} type="button" className="nb-swatch" aria-pressed={(text?.color??pen.color)===c.value} aria-label={c.name} onClick={()=>color(c.value)}><span style={{background:c.value}}/></button>)}
 <label className="nb-custom" title="Custom color">+<input type="color" aria-label="Custom color" value={text?.color??pen.color} onChange={e=>color(e.target.value)}/></label>
 </div>}
 {!text&&['pen','highlighter','eraser'].includes(pen.tool)&&<div className="nb-row" role="group" aria-label="Thickness">
 {SIZES.map(s=><IconButton key={s.name} label={s.name} aria-pressed={pen.tool==='eraser'?(pen.radius??10)===s.value*3+1:pen.size===s.value} onClick={()=>set(pen.tool==='eraser'?{radius:s.value*3+1}:{size:s.value})}><span className="rounded-full bg-current" style={{width:s.value*2+1,height:s.value*2+1}}/></IconButton>)}
 </div>}
 <IconButton label="Stylus only" title="Stylus only · Scroll with a finger" aria-pressed={pen.stylusOnly} onClick={()=>set({stylusOnly:!pen.stylusOnly})}><PenTool size={17}/></IconButton>
 </div>
 </div>
}

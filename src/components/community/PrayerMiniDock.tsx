import {useEffect, useRef, useState, type CSSProperties, type MutableRefObject, type PointerEvent, type ReactNode} from "react";
import { OFFICIAL_PRAYER_FIRE_LOGO } from "@/lib/prayerFireBrand";

export type PrayerMiniPlacement = {x:number;y:number;edge?:"left"|"right"};
type View = {left:number;top:number;width:number;height:number};
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
const edgeThreshold=22;
const tabWidth=44;
const barHeight=56;
const label = "Prayer & Fire";

export default function PrayerMiniDock({position,regionLabel,showLabel,connected,onRestore,children}:{
 position:MutableRefObject<PrayerMiniPlacement|null>;regionLabel:string;showLabel:string;connected:boolean;onRestore:()=>void;children:ReactNode;
}) {
 const [place,setPlace]=useState(position.current);
 const [ghost,setGhost]=useState<PrayerMiniPlacement|null>(null);
 const [view,setView]=useState<View>();
 const safe=useRef<HTMLSpanElement>(null);
 const suppress=useRef(0);
 const gesture=useRef<null|{
   id:number;sx:number;sy:number;rx:number;ry:number;side?:PrayerMiniPlacement["edge"];
   moved:boolean;
 }>(null);
 const put=(p:PrayerMiniPlacement|null)=>{position.current=p;setPlace(p);};
 const getView=():View=>{
  const viewport=window.visualViewport;
  const padding=safe.current?getComputedStyle(safe.current):undefined;
  const l=Math.max(8,parseFloat(padding?.paddingLeft??"0")||0);
  const r=Math.max(8,parseFloat(padding?.paddingRight??"0")||0);
  const t=Math.max(8,parseFloat(padding?.paddingTop??"0")||0);
  const b=Math.max(8,parseFloat(padding?.paddingBottom??"0")||0);
  const top=(viewport?.offsetTop??0)+t;
  const viewportBottom=(viewport?.offsetTop??0)+(viewport?.height??window.innerHeight)-b;
  const footer=document.querySelector("[data-prayer-keep-clear]")?.getBoundingClientRect();
  const lowerBound=footer&&footer.height>0&&footer.top>top+barHeight?Math.min(viewportBottom,footer.top-4):viewportBottom;
  return {left:(viewport?.offsetLeft??0)+l,top,width:Math.max(1,(viewport?.width??window.innerWidth)-l-r),
    height:Math.max(1,lowerBound-top)};
 };
 useEffect(()=>{
  const el=window.visualViewport;
  const refresh=()=>setView(getView());
  refresh();
  window.addEventListener("resize",refresh);
  el?.addEventListener("resize",refresh);
  el?.addEventListener("scroll",refresh);
  return()=>{window.removeEventListener("resize",refresh);el?.removeEventListener("resize",refresh);el?.removeEventListener("scroll",refresh);};
 },[]);
 const visible=ghost??place;
 const barWidth=(v:View)=>Math.min(320,v.width);
 const offset=(p:PrayerMiniPlacement,v:View):CSSProperties=>{
  const w=p.edge?tabWidth:barWidth(v);
  const freeX=Math.max(0,v.width-w);
  const freeY=Math.max(0,v.height-(p.edge?48:barHeight));
  return {position:"fixed",left:Math.round(v.left+(p.edge==="left"?0:p.edge==="right"?freeX:freeX*p.x)),
          top:Math.round(v.top+freeY*p.y),width:w,zIndex:160};
 };
 const normalized=(g:NonNullable<typeof gesture.current>,ev:PointerEvent<HTMLDivElement>,v:View,finish:boolean):PrayerMiniPlacement=>{
  const w=barWidth(v), freeX=Math.max(1,v.width-w),freeY=Math.max(1,v.height-barHeight);
  const y=clamp((ev.clientY-g.ry*barHeight-v.top)/freeY,0,1);
  const x=ev.clientX-g.rx*w-v.left;
  const dx=ev.clientX-g.sx;
  if(g.side){
    const inward=g.side==="left"?dx:-dx;
    if(!finish||inward<edgeThreshold)return {x:g.side==="left"?0:1,y,edge:g.side};
    return {x:g.side==="left"?0:1,y};
  }
  if(finish&&dx< -edgeThreshold&&x< -edgeThreshold)return {x:0,y,edge:"left"};
  if(finish&&dx>edgeThreshold&&x>freeX+edgeThreshold)return {x:1,y,edge:"right"};
  return {x:clamp(x/freeX,0,1),y};
 };
 const start=(ev:PointerEvent<HTMLDivElement>)=>{
  suppress.current=0; // A new deliberate press is not the synthetic click from the previous drag.
  const grab=(ev.target as Element).closest<HTMLElement>("[data-mini-grab]");
  if(!ev.isPrimary||ev.button!==0||gesture.current||!grab)return;
  // Capture on the button immediately: a fast diagonal drag can otherwise leave
  // the compact bar before its first pointermove. Ordinary taps still target it.
  try { grab.setPointerCapture(ev.pointerId); } catch { /* unavailable pointer */ }
  const rect=ev.currentTarget.getBoundingClientRect();
  gesture.current={id:ev.pointerId,sx:ev.clientX,sy:ev.clientY,rx:clamp((ev.clientX-rect.left)/rect.width,0,1),
   ry:clamp((ev.clientY-rect.top)/rect.height,0,1),side:place?.edge,moved:false};
 };
 const move=(ev:PointerEvent<HTMLDivElement>)=>{
  const g=gesture.current;if(!g||g.id!==ev.pointerId)return;
  if(!g.moved&&Math.hypot(ev.clientX-g.sx,ev.clientY-g.sy)<7)return;
  g.moved=true;
  ev.preventDefault();
  const v=getView();setView(v);setGhost(normalized(g,ev,v,false));
 };
 const end=(ev:PointerEvent<HTMLDivElement>,save:boolean)=>{
  const g=gesture.current;if(!g||g.id!==ev.pointerId)return;
  gesture.current=null;setGhost(null);
  if(g.moved){
   suppress.current=performance.now()+80;
   if(save)put(normalized(g,ev,getView(),true));
  }else if(save&&ev.pointerType==="touch"){
   // A captured touch can omit the synthetic click after an edge snap.
   // Treat a true tap explicitly; never do this for a drag or microphone control.
   suppress.current=performance.now()+350;
   ev.preventDefault();
   if(place?.edge)put({x:place.edge==="left"?0:1,y:place.y});else onRestore();
  }
 };
 return <>
   <span ref={safe} aria-hidden="true" className="pointer-events-none invisible fixed p-0" style={{
    paddingTop:"env(safe-area-inset-top)",paddingRight:"env(safe-area-inset-right)",
    paddingBottom:"env(safe-area-inset-bottom)",paddingLeft:"env(safe-area-inset-left)",
   }}/>
   <div data-prayer-mini role="region" aria-label={regionLabel} data-prayer-dock={visible?.edge??(visible?"floating":"footer")}
    style={visible&&view?offset(visible,view):undefined}
    className={visible?"":"mx-auto mb-1.5 w-[calc(100%-1rem)] max-w-md"}
    onPointerDown={start} onPointerMove={move} onPointerUp={ev=>end(ev,true)} onPointerCancel={ev=>end(ev,false)}
    onLostPointerCapture={ev=>end(ev,false)}
    onPointerLeave={ev=>{if(!gesture.current?.moved)end(ev,false);}}
    onClickCapture={ev=>{if(ev.detail>0&&performance.now()<suppress.current){suppress.current=0;ev.preventDefault();ev.stopPropagation();}}}
    onKeyDown={ev=>{
      if(!(ev.target as Element).closest("[data-mini-grab]")||!ev.key.startsWith("Arrow"))return;
      ev.preventDefault();
      const p=place??{x:.5,y:1};
      if(p.edge){put({x:p.edge==="left"?0:1,y:p.y});return;}
      const x=ev.key==="ArrowLeft"?0:ev.key==="ArrowRight"?1:p.x;
      const y=ev.key==="ArrowUp"?0:ev.key==="ArrowDown"?1:p.y;
      put({x,y,edge:ev.shiftKey?(ev.key==="ArrowLeft"?"left":ev.key==="ArrowRight"?"right":undefined):undefined});
    }}>
     {visible?.edge ? <button data-mini-grab type="button" aria-label={showLabel}
      onClick={()=>put({x:visible.edge==="left"?0:1,y:visible.y})}
      className="relative grid h-12 w-11 touch-none place-items-center rounded-xl border border-[var(--pf-gold)]/50 bg-[var(--pf-black)] focus-visible:ring-2 focus-visible:ring-[var(--pf-gold)]">
       <img src={OFFICIAL_PRAYER_FIRE_LOGO} alt={label} className="size-7 rounded-full object-contain" draggable={false} />
       {connected&&<span aria-hidden="true" className="absolute bottom-1.5 right-1.5 size-1.5 rounded-full bg-[var(--pf-gold)]"/>}
     </button> : children}
   </div>
 </>;
}

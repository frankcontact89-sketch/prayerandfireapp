import {useEffect, useLayoutEffect, useRef, useState, type ReactNode} from "react";
import {supabase} from "@/integrations/supabase/client";

// Only isolated builds opt in until the approved server cutover is ready.
export const protectedCommunityMedia =
  import.meta.env.VITE_PF_AUTHENTICATED_GROUP_MEDIA === "1" &&
  (import.meta.env.VITE_PF_ISOLATED_STAGE === "1" || import.meta.env.VITE_PF_PROTECTED_GROUP_MEDIA_READY === "1");

async function boundedBlob(response: Response, max: number): Promise<Blob> {
  const size = Number(response.headers.get("content-length"));
  if (size > max) { await response.body?.cancel(); throw Error("Media exceeds client limit"); }
  if (!response.body) throw Error("Missing media body");
  const reader = response.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const {value,done} = await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>max){await reader.cancel();throw Error("Media exceeds client limit");}
      parts.push(new Uint8Array(value));
    }
  } finally {reader.releaseLock();}
  const type = response.headers.get("content-type")?.split(";")[0] || "application/octet-stream";
  return new Blob(parts,{type});
}

async function fetchAsset(group:string,message:string|null,user:string,kind:string,signal:AbortSignal) {
  const {data:{session}}=await supabase.auth.getSession();
  if(session?.user.id!==user||signal.aborted)return undefined;
  const url=new URL("/functions/v1/community-group-media",import.meta.env.VITE_SUPABASE_URL);
  url.searchParams.set("group",group);
  if(message)url.searchParams.set("message",message);else url.searchParams.set("avatar","1");
  const response=await fetch(url,{
    signal,cache:"no-store",redirect:"error",credentials:"omit",
    headers:{Authorization:`Bearer ${session.access_token}`,apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY},
  });
  if(response.status===401||response.status===404)return undefined;
  if(!response.ok)throw Error("Group media unavailable");
  // Avatars cap at 10 MB. The app's attachment uploader currently caps at 50 MB.
  let blob=await boundedBlob(response,kind==="avatar"?10*1024*1024:50*1024*1024);
  if(kind==="audio" && blob.size>=12){
    // Legacy uploads sometimes used a .webm filename for MP4/AAC bytes.
    const header=new Uint8Array(await blob.slice(0,12).arrayBuffer());
    if(String.fromCharCode(...header.slice(4,8))==="ftyp")blob=blob.slice(0,blob.size,"audio/mp4");
  }
  if(signal.aborted)return undefined;
  return URL.createObjectURL(blob);
}

export function ProtectedGroupAsset({group,message,user,kind,children,fallback,visible=true}:{
  group:string;message:string|null;user:string;kind:string;children:(url:string)=>ReactNode;
  fallback?:ReactNode;visible?:boolean;
}) {
  const node=useRef<HTMLSpanElement>(null);
  const [activate,setActivate]=useState(!visible);
  const [url,setUrl]=useState<string>();
  useEffect(()=>{
    if(activate||!node.current)return;
    if(typeof IntersectionObserver==="undefined"){setActivate(true);return;}
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();setActivate(true);}
    },{rootMargin:"180px"});
    observer.observe(node.current);
    return()=>observer.disconnect();
  },[activate]);
  useLayoutEffect(()=>{
    if(!activate)return;
    let current:string|undefined;
    const ctl=new AbortController();
    const load=()=>void fetchAsset(group,message,user,kind,ctl.signal).then(object=>{
      if(ctl.signal.aborted){if(object)URL.revokeObjectURL(object);return;}
      if(current)URL.revokeObjectURL(current);
      current=object;
      setUrl(object);
    }).catch(()=>{});
    load();
    return()=>{
      ctl.abort();
      if(current)URL.revokeObjectURL(current);
      setUrl(undefined);
    };
  },[activate,group,kind,message,user]);
  return <span ref={node} className="block">{url?children(url):fallback??<span className="block min-h-7" aria-hidden="true"/>}</span>;
}

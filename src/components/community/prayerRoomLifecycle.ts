import {supabase} from "@/integrations/supabase/client";
export const managedPrayerSessions=import.meta.env.VITE_PF_ISOLATED_STAGE==="1" &&
 import.meta.env.VITE_PF_MANAGED_PRAYER_SESSIONS==="1";

export type PrayerSessionStatus={can_start:boolean;can_moderate:boolean;can_grant:boolean;active_id:string|null};
type Result={data:unknown;error:{code?:string}|null};
type Query=PromiseLike<Result>&{abortSignal:(signal:AbortSignal)=>PromiseLike<Result>};
const rpc=(method:string,args:Record<string,unknown>):Query=>
 (supabase.rpc as unknown as (method:string,args:Record<string,unknown>)=>Query).call(supabase,method,args);
const isUUID=(data:unknown):data is string=>typeof data==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(data);
async function run(method:string,args:Record<string,unknown>){
 const query=rpc(method,args);
 return typeof AbortSignal.timeout==="function"?await query.abortSignal(AbortSignal.timeout(3500)):await query;
}
function status(value:unknown):PrayerSessionStatus|null {
 if(!value||typeof value!=="object")return null;
 const v=value as Record<string,unknown>;
 if(typeof v.can_start!=="boolean"||typeof v.can_moderate!=="boolean"||typeof v.can_grant!=="boolean"||
    (v.active_id!==null&&!isUUID(v.active_id)))return null;
 return {can_start:v.can_start,can_moderate:v.can_moderate,can_grant:v.can_grant,active_id:v.active_id as string|null};
}
export async function prayerStatuses(rooms:string[]){
 const {data,error}=await run("prayer_sessions_status",{p_rooms:rooms.slice(0,50)});
 if(error||!data||typeof data!=="object"||Array.isArray(data))return null;
 return Object.fromEntries(rooms.flatMap(id=>{const state=status((data as Record<string,unknown>)[id]);return state?[[id,state]]:[];})) as Record<string,PrayerSessionStatus>;
}
export async function prayerStatus(room:string){
 const {data,error}=await run("prayer_session_status",{p_room:room});
 return error?null:status(data);
}
export async function admitPrayerRoom(room:string,mode:"start"|"join"){
 const {data,error}=await run(mode==="start"?"prayer_session_start":"prayer_session_join",{p_room:room});
 return error||!isUUID(data)?null:data;
}
export async function prayerSessionAction(action:"heartbeat"|"end",room:string,session:string){
 const result=await run("prayer_session_"+action,{p_room:room,p_session:session});
 return !result.error&&result.data===true;
}
export async function prayerGrantedHosts(room:string) {
 const {data,error}=await run("prayer_session_list_grants",{p_room:room});
 return !error&&Array.isArray(data)&&data.every(isUUID)?data:null;
}
export async function changePrayerGrant(room:string,user:string,allow:boolean){
 const {data,error}=await run("prayer_session_set_grant",{p_room:room,p_user:user,p_allowed:allow});
 return !error&&data===true;
}
export const managedRoomControls=(room:string,session:string)=>rpc("prayer_session_controls",{_room:room,_session:session});
export const managedRoomAction=(room:string,session:string,target:string|null,action:string)=>
 rpc("prayer_session_voice_action",{_room:room,_session:session,_target:target,_action:action});

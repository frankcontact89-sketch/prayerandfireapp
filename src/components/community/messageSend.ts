type Pending={id:string;key:string};
/** Stable only for the same draft and account/group. A confirmed send clears its slot. */
export function messageSendIds(makeId:()=>string){
 const pending=new Map<string,Pending>();
 return {
  acquire(scope:string,key:string){
   const previous=pending.get(scope);
   if(previous?.key===key)return previous.id;
   const created={id:makeId(),key};
   pending.set(scope,created);
   while(pending.size>40)pending.delete(pending.keys().next().value!);
   return created.id;
  },
  confirmed(scope:string,id:string){if(pending.get(scope)?.id===id)pending.delete(scope);},
  clear(){pending.clear();},
 };
}
export type ConfirmedMessage={id:string;newlyConfirmed:boolean};
export async function writeMessageOnce(
 id:string,insert:()=>Promise<{id:string}|null>,lookup:()=>Promise<{id:string}|null>,
):Promise<ConfirmedMessage|null>{
 try{
  const written=await insert();
  if(written?.id===id)return {id,newlyConfirmed:true};
 }catch{/* A network failure can occur after the row is committed. */}
 try{return (await lookup())?.id===id?{id,newlyConfirmed:false}:null;}
 catch{return null;}
}

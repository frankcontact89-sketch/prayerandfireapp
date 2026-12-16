export type MessageDeletionRole = "author"|"admin";
export function deletionLabel(role: MessageDeletionRole|null|undefined,lang:"en"|"es"|"pt"):string {
 if(role==="admin") return {en:"This message was deleted by an administrator.",es:"Este mensaje fue eliminado por un administrador.",pt:"Esta mensagem foi excluída por um administrador."}[lang];
 return {en:"This message was deleted.",es:"Este mensaje fue eliminado.",pt:"Esta mensagem foi excluída."}[lang];
}
export function redactDeletedMessage<T extends {deleted_at?:string|null}>(message:T):T {
 if(!message.deleted_at)return message;
 return {...message,body:null,media_url:null,media_type:null,url:undefined,reply_to:null,pinned_at:null,starred:false};
}

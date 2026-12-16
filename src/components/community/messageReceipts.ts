export type ReceiptSummary={id:string;known:boolean;total:number|null;read:number;delivered:number};
export type ReceiptState="sent"|"delivered-partial"|"delivered"|"read-partial"|"read";
export function groupReceiptStatus(summary?:ReceiptSummary,legacyRead=0,legacyDelivered=0):ReceiptState{
 const read=summary?.read??legacyRead, delivered=summary?.delivered??legacyDelivered;
 const total=summary?.known?summary.total:null;
 if(read>0)return total!==null&&total>0&&read===total?"read":"read-partial";
 if(delivered>0)return total!==null&&total>0&&delivered===total?"delivered":"delivered-partial";
 return "sent";
}

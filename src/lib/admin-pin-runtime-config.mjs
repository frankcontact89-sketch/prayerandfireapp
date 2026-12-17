const original = "https://xikmhnulxksadgvzajdk.supabase.co";

export function resolveAdminPinEndpoint(options) {
  const {mode,approved,isolated,origin,fixtureOrigin,platform,native,devicePlugin}=options;
  if(approved!=="1"||platform!=="ios"||native!==true||devicePlugin!==true||typeof origin!=="string")return null;
  let u;
  try {u=new URL(origin);} catch {return null;}
  if(u.protocol!=="https:"||u.username||u.password||u.pathname!=="/"||u.search||u.hash)return null;
  if(mode==="isolated-test") {
    if(isolated!=="1"||u.origin===original||u.origin!==fixtureOrigin)return null;
  } else if(mode==="approved-ios") {
    if((isolated!==undefined&&isolated!==""&&isolated!=="0")||u.origin!==original)return null;
  } else return null;
  return new URL("/functions/v1/admin-pin",u);
}

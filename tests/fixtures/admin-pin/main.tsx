import React from "react";
import {createRoot} from "react-dom/client";
import {AdminPinBoundary} from "../../../src/components/admin/AdminPinBoundary";
import "../../../src/index.css";

const query=new URL(location.href).searchParams;
const enabled=query.get("available") === "true";
const verify=enabled ? async () => query.get("deny") !== "true" : null;
const onSessionChange=(listener:()=>void)=>{
  window.addEventListener("fixture-session-change",listener);
  return ()=>window.removeEventListener("fixture-session-change",listener);
};
function Fixture() {
 const [ready,setReady]=React.useState(!query.has("enrollment"));
 return <AdminPinBoundary language={query.get("language")??"en"} activeAdmin={query.get("role")!=="member"}
   verify={verify} verifiedFactor={async()=> "fixture-totp"}
   authenticatorReady={ready} renderAuthenticator={query.has("enrollment") ?
     <button onClick={()=>setReady(true)}>Verify fixture authenticator</button> : undefined}
   onSessionChange={onSessionChange} renderPanel={()=><h3>Fixture primary admin panel</h3>}
   onBack={()=>{}}/>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);

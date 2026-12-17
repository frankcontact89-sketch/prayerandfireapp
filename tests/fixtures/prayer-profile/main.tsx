import React, { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import VoiceRoom from "../../../src/components/community/VoiceRoom";
import "../../../src/index.css";

const user = "10000000-0000-4000-8000-000000000002";
const group = "10000000-0000-4000-8000-000000000010";
function Fixture() {
  const [language, setLanguage] = useState("en");
  const channelClosed = useRef(Promise.resolve());
  const [open, setOpen] = useState(false);
  return <>
    <select aria-label="Fixture language" value={language} onChange={e=>setLanguage(e.target.value)}><option>en</option><option>es</option><option>pt</option></select>
    <button onClick={()=>setOpen(true)}>Join fixture room</button>
    {open && <VoiceRoom groupId={group} userId={user} userName="Fixture listener" name="Fixture room"
      language={language} notifyOnStart={false} onClose={()=>setOpen(false)} channelClosed={channelClosed}
      minimized={false} onRestore={()=>{}} onMinimize={()=>{}}/>}
  </>;
}
createRoot(document.getElementById("root")!).render(<Fixture/>);

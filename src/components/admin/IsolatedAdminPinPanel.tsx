import {useCallback,useMemo,useState} from "react";
import { isPrimaryAdminIdentity } from "@/hooks/useUserRole";
import { supabase } from "@/integrations/supabase/client";
import { useAppLanguage } from "@/lib/app-language";
import { createIsolatedAdminPinClient } from "@/lib/admin-pin-isolated";
import { AdminPanel } from "@/components/AdminPanel";
import { AdminPinBoundary } from "./AdminPinBoundary";
import { keepAdminEnrollmentStep } from "@/lib/admin-authenticator-reauth.mjs";
import { AdminAuthenticatorSetup } from "./AdminAuthenticatorSetup";

const verifiedFactor=async()=>{
  const {data,error}=await supabase.auth.mfa.listFactors();
  const verified=data?.totp?.filter(factor=>factor.status==="verified")??[];
  return !error && verified.length===1?verified[0].id:undefined;
};
const remoteLock=()=>{
  // A transport error cannot reopen the panel. Backend grant expiry and
  // authorization remain authoritative while the app is offline.
  void Promise.resolve(supabase.rpc("pf_admin_lock_current_session")).catch(()=>{});
};
export function IsolatedAdminPinPanel(props: Parameters<typeof AdminPanel>[0] & { activeUserId?: string }) {
  const {language}=useAppLanguage();
  const verify=useMemo(createIsolatedAdminPinClient,[]);
  const owner = props.activeUserId;
  const onSessionChange=useCallback((lock:(keepEnrollmentStep?:boolean)=>void)=>{
    const {data}=supabase.auth.onAuthStateChange((event,session)=>{
      if(event!=="INITIAL_SESSION")lock(keepAdminEnrollmentStep(event,owner,session?.user.id));
    });
    return ()=>data.subscription.unsubscribe();
  },[owner]);
  const [verifiedOwner,setVerifiedOwner]=useState<string | undefined>();
  const showEnrollment = import.meta.env.VITE_PF_ADMIN_PIN_MODE === "approved-ios" &&
    import.meta.env.VITE_PF_ADMIN_PIN_ENROLLMENT === "1" && isPrimaryAdminIdentity(owner);
  return <AdminPinBoundary language={language} activeAdmin={props.isAdmin && !props.loading}
    verify={verify} verifiedFactor={verifiedFactor} onSessionChange={onSessionChange} onRemoteLock={verify?remoteLock:undefined}
    authenticatorReady={!showEnrollment || verifiedOwner === owner}
    renderAuthenticator={showEnrollment && owner ? <AdminAuthenticatorSetup key={owner} language={language} owner={owner} onVerifiedOwner={setVerifiedOwner}/> : undefined}
    onBack={props.onBack} renderPanel={onBack=><AdminPanel {...props} onBack={onBack}/>}/>;
}

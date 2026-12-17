import { Capacitor, registerPlugin } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";
import { resolveAdminPinEndpoint } from "./admin-pin-runtime-config.mjs";
import { makeAdminPinClient } from "./admin-pin-client.mjs";

export type PinPurpose = "unlock" | "setup" | "change" | "recover";
export type PinAttempt = { purpose: PinPurpose; pin: string; otp: string; factor?: string };
const pinMode = import.meta.env.VITE_PF_ADMIN_PIN_MODE;
// In a PIN validation build, a missing endpoint or plugin locks the panel;
// it does not fall back to the legacy panel.
export const useIsolatedAdminPinPanel = pinMode === "isolated-test" || pinMode === "approved-ios";
type DeviceProof = {
  getOrCreateKey(input: {account:string}): Promise<{deviceId:string; publicKey:string}>;
  signChallenge(input: {account:string; challenge:string}): Promise<{signature:string}>;
};
const device = registerPlugin<DeviceProof>("AdminDeviceProof");

export function createIsolatedAdminPinClient(): ((attempt: PinAttempt) => Promise<boolean>) | null {
  try {
    const url = resolveAdminPinEndpoint({
      mode: pinMode, approved: import.meta.env.VITE_PF_ADMIN_PIN_APPROVED,
      isolated: import.meta.env.VITE_PF_ISOLATED_STAGE,
      origin: import.meta.env.VITE_SUPABASE_URL,
      fixtureOrigin: import.meta.env.VITE_PF_ADMIN_PIN_ISOLATED_ORIGIN,
      platform: Capacitor.getPlatform(), native: Capacitor.isNativePlatform(),
      devicePlugin: Capacitor.isPluginAvailable("AdminDeviceProof"),
    });
    const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!url || typeof key !== "string" || !key) return null;
    return makeAdminPinClient({
      device,
      session: async () => (await supabase.auth.getSession()).data.session,
      invoke: async (token: string, body: unknown) => {
        const response = await fetch(url,{
          method: "POST", redirect:"error", credentials:"omit", cache:"no-store",
          signal: AbortSignal.timeout(5000),
          headers: {Authorization:"Bearer "+token, apikey:key, "Content-Type":"application/json"},
          body:JSON.stringify(body),
        });
        return response.ok ? response.json() : null;
      },
    });
  } catch { return null; }
}

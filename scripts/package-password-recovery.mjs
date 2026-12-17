// Prepare the static page for a reviewed website deployment. Does not deploy.
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const target = process.argv[2];
if (!target) throw Error("Usage: node scripts/package-password-recovery.mjs <staging-directory>");
const env = await readFile(join(root, ".env.production"), "utf8");
const origin = env.match(/^VITE_SUPABASE_URL="([^"]+)"\s*$/m)?.[1];
const key = env.match(/^VITE_SUPABASE_PUBLISHABLE_KEY="([^"]+)"\s*$/m)?.[1];
const expected = "https://xikmhnulxksadgvzajdk.supabase.co";
const jwtRole = () => {
  try { return JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString()).role; }
  catch { return null; }
};
if (origin !== expected || !key || !(key.startsWith("sb_publishable_") || jwtRole() === "anon")) throw Error("Expected the original project and a browser-safe public key");
const out = resolve(target, "reset-password");
await mkdir(out, {recursive:true});
for (const file of ["index.html","recovery.css","recovery.mjs"]) await copyFile(join(root,"site-auth/password-recovery",file),join(out,file));
await writeFile(join(out,"recovery-config.mjs"), `export const AUTH_ORIGIN = ${JSON.stringify(origin)};\nexport const AUTH_PUBLISHABLE_KEY = ${JSON.stringify(key)};\n`);

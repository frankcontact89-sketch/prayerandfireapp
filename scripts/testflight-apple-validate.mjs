import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

// The runner has emitted exit 0 alongside an Apple API timeout. Demand Apple's
// actual validation success line as well; never treat the exit code alone as proof.
export function classifyValidation({ status, error, output }) {
  const success = /^(?:VERIFY SUCCEEDED with no errors\b|No errors(?:,\s*\d+ warnings?)?,?\s+validating archive at\b)/im.test(output);
  const errorLine = /\bERROR:|\bERROR ITMS-|Failed to determine the Apple ID|\bVERIFY FAILED\b/i.test(output);
  const timedOut = error?.code === "ETIMEDOUT" || /\b(?:Code=-1001|request timed out|request timeout)\b/i.test(output);
  return status === 0 && !error && success && !errorLine && !timedOut ? "verified"
    : timedOut && !/ERROR ITMS-|VERIFY FAILED/i.test(output) ? "retry-timeout" : "rejected";
}

export async function validateApple({ run = spawnSync, delay = ms => new Promise(resolve => setTimeout(resolve, ms)),
  print = console.log, env = process.env } = {}) {
  const args = ["altool", "--validate-app", "--type", "ios", "--file", env.IPA_PATH,
    "--apiKey", env.APP_STORE_CONNECT_KEY_ID, "--apiIssuer", env.APP_STORE_CONNECT_ISSUER_ID];
  if (args.some(arg => typeof arg !== "string" || !arg)) throw new Error("Apple validation configuration is missing");
  for (let attempt = 1; attempt <= 3; attempt++) {
    const result = run("xcrun", args, { timeout: 145_000, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
    const output = [result.stdout, result.stderr].filter(Boolean).join("\n");
    const outcome = classifyValidation({ status: result.status, error: result.error, output });
    if (outcome === "verified") { print("Apple explicitly confirmed validation of the signed IPA."); return; }
    if (outcome !== "retry-timeout" || attempt === 3) {
      // Provider messages describe the validation error; avoid printing credentials.
      print(output.split("\n").filter(line => /ERROR|FAILED|ITMS-/.test(line)).slice(-12).join("\n"));
      throw new Error("Apple did not confirm validation (" + outcome + ")");
    }
    print("Apple validation timed out; retrying the same IPA without uploading (" + attempt + "/3).");
    await delay(attempt * 4000);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await validateApple();

import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

export const origin = "https://reimagined-goldfish-69xw65vx9wxqc97r-18840.app.github.dev";
const signature = 'auth-community-private-prayer-v1';
const maxAge = 2 * 60 * 60 * 1000;

export async function verifyCodespace({ target, key, now = Date.now() }, request = fetch) {
  assert.equal(target, origin, 'Only the approved isolated QA origin may be checked');
  const encoded = /^[-\w]+\.([-\w]+)\.[-\w]+$/.exec(key ?? '')?.[1];
  assert.equal(encoded && JSON.parse(Buffer.from(encoded, 'base64url')).role, 'anon', 'Expected the isolated public anon key');
  for (const path of ['/auth/v1/health', '/__qa/readiness']) {
    const response = await request(origin + path, {
      headers: { apikey: key },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    assert.ok(response.ok, 'Independent HTTPS health or QA verification failed');
    const data = await response.json();
    if (path === '/auth/v1/health') {
      assert.ok(data.ok === true && data.environment === 'isolated-qa');
    } else {
      assert.equal(data.origin, origin);
      assert.equal(data.verification, signature);
      assert.ok(Number.isSafeInteger(data.checkedAt) && data.checkedAt <= now && now - data.checkedAt <= maxAge,
        'A recent two-account Community and private Prayer Room test is required');
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    await verifyCodespace({ target: process.env.PF_STAGE_URL, key: process.env.PF_STAGE_KEY });
    console.log('PASS: independent HTTPS staging and a recent two-account Auth, Community and private Prayer Room verification.');
  } catch {
    console.error('FAIL: isolated Codespace HTTPS/QA proof did not pass. Refusing TestFlight upload.');
    process.exitCode = 1;
  }
}

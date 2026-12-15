const retryableStatuses = new Set([408, 429, 500, 502, 503, 504]);
const retryableCodes = new Set(["ETIMEDOUT", "ECONNRESET", "EPIPE", "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "UND_ERR_SOCKET"]);

export async function verifiedGet(url, headers, {
  transport = fetch, delay = ms => new Promise(resolve => setTimeout(resolve, ms)),
  label = "Service",
} = {}) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await transport(url, {
        method: "GET", headers, redirect: "error", signal: AbortSignal.timeout(15_000),
      });
      if (r.status !== 200) {
        // Dispose response bodies before a retry; never use a redirect as success.
        await r.body?.cancel().catch(() => {});
        throw Object.assign(new Error(label + " HTTP " + r.status), { httpStatus: r.status });
      }
      return r;
    } catch (e) {
      if (attempt === 3 || !(retryableStatuses.has(e?.httpStatus)
          || e?.name === "TimeoutError" || retryableCodes.has(e?.cause?.code ?? e?.code))) {
        throw new Error(label + " GET failed after " + attempt + " attempt(s): " +
          (e?.httpStatus ? "HTTP " + e.httpStatus : e?.name ?? "network error"));
      }
      await delay(attempt * 2000);
    }
  }
  throw new Error(label + " GET did not complete");
}

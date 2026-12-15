export const AUTH_REQUEST_MS = 8_000;
export const AUTH_UI_MS = 12_000;

export class AuthDeadlineError extends Error {
  constructor() {
    super("Prayer & Fire authentication timed out");
    this.name = "AuthDeadlineError";
  }
}

export function withAuthDeadline<T>(operation: PromiseLike<T>, timeoutMs = AUTH_UI_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new AuthDeadlineError()), timeoutMs);
  });
  return Promise.race([operation, deadline]).finally(() => clearTimeout(timer));
}

export function createStageAuthFetch(origin: string, transport: typeof fetch = globalThis.fetch,
  timeoutMs = AUTH_REQUEST_MS): typeof fetch {
  return async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(request?.url ?? String(input));
    const authRequest = url.origin === origin &&
      (url.pathname.startsWith("/auth/v1/") || url.pathname === "/rest/v1/rpc/get_username_by_email");
    if (!authRequest) return transport(input, init);

    const previous = init?.signal ?? request?.signal;
    const controller = new AbortController();
    const abort = () => controller.abort(previous?.reason);
    if (previous?.aborted) abort();
    else previous?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => controller.abort(new AuthDeadlineError()), timeoutMs);
    try {
      return await transport(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      previous?.removeEventListener("abort", abort);
    }
  };
}

export function isAuthConnectionError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const authError = error as { name?: string; message?: string; status?: number };
  return error instanceof AuthDeadlineError || authError.name === "AuthRetryableFetchError" ||
    authError.name === "AbortError" || authError.status === 0 || (authError.status ?? 0) >= 500 ||
    /failed to fetch|load failed|network(?: error| request failed)|timed out|timeout/i.test(authError.message ?? "");
}

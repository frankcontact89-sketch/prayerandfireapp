import { createContext, useCallback, useContext, useEffect, useRef } from "react";

export type AdminRefresh = () => Promise<void>;
export const AdminRefreshContext = createContext<((refresh: AdminRefresh) => () => void) | null>(null);

/** Only the mounted tab registers. Reads share a flight with its initial load. */
export function useAdminRefresh() {
  const flight = useRef<Promise<void>>();
  const run = useCallback((load: AdminRefresh) => {
    if (flight.current) return flight.current;
    const next = Promise.resolve().then(load).finally(() => {
      if (flight.current === next) flight.current = undefined;
    });
    flight.current = next;
    return next;
  }, []);
  const afterWrite = useCallback(async (load: AdminRefresh) => {
    // A GET started before a mutation completed may return the old snapshot.
    await flight.current?.catch(() => {});
    await run(load);
  }, [run]);
  return { run, afterWrite };
}

export function useRegisterAdminRefresh(refresh: AdminRefresh) {
  const register = useContext(AdminRefreshContext);
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => register?.(() => latest.current()), [register]);
}

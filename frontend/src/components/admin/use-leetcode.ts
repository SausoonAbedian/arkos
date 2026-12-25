import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "@/lib/admin-api";

export type LeetCodeProblem = "unreachable" | "userNotFound" | "rateLimited" | "blocked" | "sessionExpired" | "sessionOfAnotherUser";
/** running: what a refresh is up to, "" when it has only just begun, null when none is running. */
export type LeetCodeState = {
  user: string | null;
  lastTriedAt: string | null;
  updatedAt: string | null;
  problem: LeetCodeProblem | null;
  running: string | null;
  hasSession: boolean;
};

const LOOK_AGAIN_MS = 1500;

/** How the LeetCode page is kept up to date, looked at again and again for as long as a refresh is running. */
export function useLeetCode() {
  const [state, setState] = useState<LeetCodeState>();
  const [failed, setFailed] = useState(false);

  const load = useCallback(
    () =>
      adminFetch<LeetCodeState>("/leetcode").then(
        (loaded) => {
          setState(loaded);
          setFailed(false);
        },
        () => setFailed(true),
      ),
    [],
  );

  useEffect(() => void load(), [load]);

  const running = !!state && state.running !== null;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(load, LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [running, load]);

  return { state, failed, load };
}

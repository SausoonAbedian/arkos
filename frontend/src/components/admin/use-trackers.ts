import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "@/lib/admin-api";

export type TrackerProblem = "unreachable" | "userNotFound" | "rateLimited" | "blocked" | "sessionExpired" | "sessionOfAnotherUser";
/** running: what a refresh is up to, "" when it has only just begun, null when none is running. */
export type TrackerState = { lastTriedAt: string | null; updatedAt: string | null; problem: TrackerProblem | null; running: string | null };
export type Trackers = {
  gitHubUser: string | null;
  leetCodeUser: string | null;
  intervalMinutes: number;
  hasLeetCodeSession: boolean;
  gitHub: TrackerState;
  leetCode: TrackerState;
};

const LOOK_AGAIN_MS = 1500;

/** How the trackers are doing, looked at again and again for as long as one is running. */
export function useTrackers() {
  const [trackers, setTrackers] = useState<Trackers>();
  const [failed, setFailed] = useState(false);

  const load = useCallback(
    () =>
      adminFetch<Trackers>("/trackers").then(
        (loaded) => {
          setTrackers(loaded);
          setFailed(false);
        },
        () => setFailed(true),
      ),
    [],
  );

  useEffect(() => void load(), [load]);

  const running = trackers && (trackers.gitHub.running !== null || trackers.leetCode.running !== null);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(load, LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [running, load]);

  return { trackers, failed, load };
}

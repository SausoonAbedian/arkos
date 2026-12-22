import { useCallback, useEffect, useRef, useState } from "react";
import { adminFetch, AdminError } from "@/lib/admin-api";
import type { ContentBody, PageKey, PhotoSizes } from "@/lib/content";

export type Problem = { blockId: string | null; field: string; message: string };
export type Draft = { body: ContentBody; photos: PhotoSizes; version: number; publishedVersion: number; publishedAt: string | null };

export type SaveState =
  | "loading"
  | "saved"
  | "unsaved"
  | "saving"
  /** Something in the draft has to be fixed first. */
  | "refused"
  /** Another window saved a newer version. */
  | "outdated"
  | "offline"
  | "signed-out";

const SAVE_AFTER_MS = 900;
const RETRY_AFTER_MS = 5000;

/** Saves still under way for a page that was left. Coming back waits for them, or it would show the text from before. */
const leaving = new Map<PageKey, Promise<unknown>>();

function stateFor(error: unknown): SaveState {
  const status = error instanceof AdminError ? error.status : 0;
  if (status === 401) return "signed-out";
  if (status === 409) return "outdated";
  if (status === 422) return "refused";
  return "offline";
}

/** A page's draft, saved by itself shortly after every change. */
export function useDraft(key: PageKey) {
  const [draft, setDraft] = useState<Draft>();
  const [state, setState] = useState<SaveState>("loading");
  const [problems, setProblems] = useState<Problem[]>([]);
  // What the timer and the save itself need to read at the moment they run.
  const latest = useRef<ContentBody>(undefined);
  const version = useRef(0);
  const saving = useRef<Promise<boolean>>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const load = useCallback(async () => {
    try {
      await leaving.get(key);
      const loaded = await adminFetch<Draft>(`/content/${key}`);
      latest.current = undefined;
      version.current = loaded.version;
      setDraft(loaded);
      setProblems([]);
      setState("saved");
    } catch (error) {
      setState(stateFor(error));
    }
  }, [key]);

  /** Saves whatever hasn't been saved yet. True once nothing is left to save. */
  const save = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    // One save at a time, because each builds on the version the one before it made.
    while (saving.current) await saving.current;
    const body = latest.current;
    if (!body) return true;

    const run = async () => {
      setState("saving");
      try {
        version.current = (await adminFetch<{ version: number }>(`/content/${key}`, { method: "PUT", json: { body, version: version.current } })).version;
        setProblems([]);
        if (latest.current === body) {
          latest.current = undefined;
          setState("saved");
        } else {
          setState("unsaved");
        }
        setDraft((current) => current && { ...current, version: version.current });
        return true;
      } catch (error) {
        const next = stateFor(error);
        setState(next);
        if (error instanceof AdminError) setProblems(error.problems);
        return false;
      }
    };
    saving.current = run();
    const done = await saving.current;
    saving.current = undefined;
    return done && latest.current === undefined;
  }, [key]);

  const change = useCallback(
    (update: (body: ContentBody) => ContentBody) => {
      setDraft((current) => {
        if (!current) return current;
        const body = update(current.body);
        latest.current = body;
        return { ...current, body };
      });
      setState((current) => (current === "outdated" || current === "signed-out" ? current : "unsaved"));
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), SAVE_AFTER_MS);
    },
    [save],
  );

  useEffect(() => {
    if (state !== "offline" || !latest.current) return;
    const retry = setTimeout(() => void save(), RETRY_AFTER_MS);
    return () => clearTimeout(retry);
  }, [state, save]);

  const addPhoto = useCallback((id: string, width: number, height: number) => {
    setDraft((current) => current && { ...current, photos: { ...current.photos, [id]: { width, height } } });
  }, []);

  const publish = useCallback(async (): Promise<boolean> => {
    if (!(await save())) return false;
    const sent = version.current;
    const run = async () => {
      try {
        await adminFetch(`/content/${key}/publish`, { json: { version: sent } });
        setProblems([]);
        setDraft((current) => current && { ...current, publishedVersion: sent, publishedAt: new Date().toISOString() });
        return true;
      } catch (error) {
        if (error instanceof AdminError && error.status === 422) setProblems(error.problems);
        else setState(stateFor(error));
        return false;
      }
    };
    // What is typed meanwhile is saved after this, as a newer version that visitors don't see yet.
    saving.current = run();
    const done = await saving.current;
    saving.current = undefined;
    return done;
  }, [key, save]);

  useEffect(() => {
    // Asks the server, then updates; nothing is set during the effect itself.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    return () => {
      // Switching to another page of Admin: save what's left rather than lose it.
      if (!latest.current) return;
      const last = save();
      leaving.set(key, last);
      void last.then(() => leaving.get(key) === last && leaving.delete(key));
    };
  }, [key, load, save]);

  const unsaved = state !== "saved" && state !== "loading";
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [unsaved]);

  return { draft, state, problems, change, save, publish, load, addPhoto };
}

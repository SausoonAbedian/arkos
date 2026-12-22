import { useCallback, useSyncExternalStore } from "react";

/** What was typed but not saved, by form. Outside the forms, because opening another page of Admin takes a form away. */
const kept = new Map<string, object>();
const listeners = new Set<() => void>();
const NOTHING = {};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

const warn = (event: BeforeUnloadEvent) => event.preventDefault();

function keep(form: string, typed: object) {
  if (Object.keys(typed).length > 0) kept.set(form, typed);
  else kept.delete(form);
  // Adding the same listener twice adds it once.
  if (kept.size > 0) addEventListener("beforeunload", warn);
  else removeEventListener("beforeunload", warn);
  listeners.forEach((listener) => listener());
}

/**
 * The changed fields of a form with a Save button. They outlive a visit to another page of Admin, and reloading or
 * closing the page warns while there are any. They stay in memory only, but still: never for a password or a key.
 */
export function useUnsaved<T extends object>(form: string) {
  const read = () => (kept.get(form) ?? NOTHING) as Partial<T>;
  const typed = useSyncExternalStore(subscribe, read, () => NOTHING as Partial<T>);

  /** Typing the saved value again leaves nothing to save. */
  const type = useCallback(
    <K extends keyof T>(field: K, value: T[K], saved: T[K]) => {
      const next = { ...kept.get(form) } as Partial<T>;
      if (value === saved) delete next[field];
      else next[field] = value;
      keep(form, next);
    },
    [form],
  );

  /** Call it with what was sent once that is saved. What was typed in the meantime stays unsaved. */
  const forget = useCallback(
    (sent: Partial<T>) => {
      const left = Object.entries(kept.get(form) ?? NOTHING).filter(([field, value]) => value !== sent[field as keyof T]);
      keep(form, Object.fromEntries(left));
    },
    [form],
  );

  return { typed, type, forget };
}

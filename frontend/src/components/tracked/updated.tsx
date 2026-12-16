import { en } from "@/content/en";
import { everyWhile } from "@/lib/tracked";
import { LocalTime } from "./local-time";

export function Updated({ at, intervalMinutes }: { at: string; intervalMinutes: number }) {
  return (
    <p className="text-sm text-ash">
      {en.tracked.updated} <LocalTime at={at} withTime />. {en.tracked.checks(everyWhile(intervalMinutes))}
    </p>
  );
}

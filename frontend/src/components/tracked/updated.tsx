import type { Text } from "@/content/text";
import { LocalTime } from "./local-time";

const OFTEN = [30, 60, 180, 360, 720, 1440, 10080] as const;

export function Updated({ text, at, intervalMinutes }: { text: Text; at: string; intervalMinutes: number }) {
  // Anything else can't be chosen in Admin; the nearest one is close enough.
  const often = OFTEN.findLast((minutes) => minutes <= intervalMinutes) ?? OFTEN[0];
  const [before, after] = text.around("tracked.updated", "when", { often: text.t(`tracked.every.${often}`) });
  return (
    <p className="text-sm text-ash">
      {before}
      <LocalTime at={at} withTime />
      {after}
    </p>
  );
}

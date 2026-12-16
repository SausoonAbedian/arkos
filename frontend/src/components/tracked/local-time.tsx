"use client";

import { useSyncExternalStore } from "react";
import { useText } from "@/components/language/text-provider";

const never = () => () => {};

type Props = { at: string; withTime?: boolean };

/** A moment in the visitor's own time zone. The server doesn't know it, so it sends UTC and the browser corrects it. */
export function LocalTime({ at, withTime = false }: Props) {
  const { locale } = useText();
  const format = (timeZone?: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium", ...(withTime && { timeStyle: "short" }), timeZone }).format(new Date(at));
  const text = useSyncExternalStore(never, () => format(), () => format("UTC") + (withTime ? " UTC" : ""));
  return <time dateTime={at}>{text}</time>;
}

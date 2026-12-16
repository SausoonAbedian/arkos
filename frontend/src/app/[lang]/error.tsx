"use client";

import { useText } from "@/components/language/text-provider";

export default function SiteError({ reset }: { reset: () => void }) {
  const { t } = useText();
  return (
    <main id="content" className="flex flex-1 flex-col items-center justify-center gap-6 px-5 py-32 text-center">
      <h1 className="text-4xl font-medium">{t("error.title")}</h1>
      <button type="button" onClick={reset} className="border border-gold/40 px-5 py-2.5 hover:border-gold hover:text-amber">
        {t("error.retry")}
      </button>
    </main>
  );
}

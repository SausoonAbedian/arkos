import Link from "next/link";
import { getText } from "@/content/server-text";

export default async function NotFound() {
  const { t } = await getText();
  return (
    <main id="content" className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-5 py-32 sm:px-8">
      <h1 className="text-5xl font-medium sm:text-6xl">{t("missing.title")}</h1>
      <p className="mt-6 max-w-md text-lg text-ivory/85">{t("missing.text")}</p>
      <p className="mt-6">
        <Link href="/" className="text-amber underline decoration-gold/50 underline-offset-4 hover:decoration-amber">
          {t("missing.home")}
        </Link>
      </p>
    </main>
  );
}

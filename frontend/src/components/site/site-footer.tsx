import Image from "next/image";
import Link from "next/link";
import { getText } from "@/content/server-text";
import { PAGES } from "./pages";

export async function SiteFooter() {
  const { t } = await getText();
  return (
    <footer className="mt-auto border-t border-gold/15">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-10 text-sm text-ash sm:px-8 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-4">
          <Image src="/arkos-mark.svg" alt="" width={28} height={28} unoptimized />
          <div className="space-y-1">
            <p>{t("footer.copyright")}</p>
            {/* Required by MaxMind, word for word, so it isn't translated. */}
            <p lang="en" className="text-xs">
              This product includes GeoLite Data created by MaxMind, available from{" "}
              <a href="https://www.maxmind.com" rel="noopener" className="underline underline-offset-2 hover:text-amber">
                https://www.maxmind.com
              </a>
              .
            </p>
          </div>
        </div>
        <ul className="flex flex-wrap gap-x-6 gap-y-2">
          {PAGES.map((page) => (
            <li key={page}>
              <Link href={`/${page}`} className="transition-colors hover:text-amber">
                {t(`page.${page}`)}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </footer>
  );
}

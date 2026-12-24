import Link from "next/link";
import { ChangeEntry, VersionTop } from "@/components/content/changelog-view";
import { en } from "@/content/en";
import type { Version } from "@/lib/changelog";
import { Card, CardTop } from "./card";

const { changelog } = en;
/** The page has the rest. */
const MOST = 4;

/** The newest version only, on the same circuit line as the page. It is never filled up with older ones. */
export function ChangelogCard({ version }: { version: Version }) {
  const shown = version.changes.slice(0, MOST);
  const more = version.changes.length - shown.length;
  return (
    <Card id="changelog">
      <CardTop title={changelog.title} href="/changelog" more={changelog.all} />
      <div className="mt-10 grid gap-x-12 gap-y-6 cards:mt-[clamp(1rem,4svh,3rem)] lg:grid-cols-[14rem_1fr] low:mt-4">
        <p className="rise-on-scroll font-display text-3xl leading-tight font-medium [--wait:0.08s]">{version.date.slice(0, 4)}</p>
        <div className="circuit-rail relative">
          {/* The card's circuits start from the line. */}
          <span data-circuits-start aria-hidden className="absolute top-0 bottom-0 left-0 w-4" />
          <div data-newest className="circuit-stop relative pl-10 sm:pl-14">
            <div className="rise-on-scroll [--wait:0.17s]">
              <VersionTop version={version} level={3} card />
            </div>
            <ul className="mt-6 grid gap-x-10 gap-y-6 border-l border-gold/25 pl-6 [--first:0.26s] cards:lg:grid-cols-2 low:mt-3 low:gap-y-3">
              {shown.map((change) => (
                <li key={change[1]} className="rise-on-scroll min-w-0">
                  <ChangeEntry change={change} short />
                </li>
              ))}
            </ul>
            {more > 0 && (
              <p className="rise-on-scroll mt-5 pl-6 text-sm [--wait:0.6s] low:mt-3">
                <Link href="/changelog" className="relative text-amber underline underline-offset-[3px] after:absolute after:-inset-x-2 after:-inset-y-4 hover:text-hot">
                  {changelog.more(more)}
                </Link>
              </p>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

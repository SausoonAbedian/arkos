import { getText } from "@/content/server-text";
import { DIFFICULTIES, type LeetCodePage } from "@/lib/tracked";
import { ProblemTable } from "./problem-table";
import { RingChart } from "./ring-chart";
import { Updated } from "./updated";

export async function LeetCodeView({ page }: { page: LeetCodePage }) {
  const text = await getText();
  const { t } = text;
  const total = DIFFICULTIES.reduce((sum, difficulty) => sum + page.solved[difficulty], 0);
  return (
    <main id="content" className="relative flex-1 overflow-x-clip pb-28">
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 h-[40rem] bg-[url(/traces.svg)] bg-[position:80%_32%] bg-no-repeat opacity-35 mask-[radial-gradient(60%_75%_at_82%_35%,black,transparent)]"
      />
      <header className="relative mx-auto max-w-6xl px-5 pt-20 pb-14 sm:px-8 sm:pt-28">
        <h1 className="text-5xl leading-none font-medium sm:text-7xl">{t("page.leetcode")}</h1>
        <p className="mt-6 max-w-xl text-lg text-ivory/85">
          {t("leetcode.intro")}{" "}
          <a href={`https://leetcode.com/u/${page.user}/`} rel="me noopener" className="text-amber underline decoration-gold/50 underline-offset-4 hover:decoration-amber">
            {t("leetcode.profile")}
          </a>
        </p>
        <div className="mt-4">
          <Updated text={text} at={page.updatedAt} intervalMinutes={page.intervalMinutes} />
        </div>
      </header>
      <section aria-label={t("leetcode.solved")} className="relative mx-auto max-w-6xl px-5 sm:px-8">
        <RingChart solved={page.solved} available={page.available} />
      </section>
      {page.problems.length > 0 && (
        <section className="relative mx-auto max-w-6xl px-5 pt-20 sm:px-8">
          <h2 className="text-3xl font-medium sm:text-4xl">{t("leetcode.list")}</h2>
          {page.problems.length < total && <p className="mt-3 max-w-xl text-ash">{t("leetcode.partial", { listed: page.problems.length, total })}</p>}
          <div className="mt-8">
            <ProblemTable problems={page.problems} />
          </div>
        </section>
      )}
    </main>
  );
}

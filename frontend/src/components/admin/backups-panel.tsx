"use client";

import { Check, Download, KeyRound, LoaderCircle, LockKeyhole, RotateCcw, TriangleAlert, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { adminFetch, showChanges } from "@/lib/admin-api";
import { BY_NAMES, restoreNews, rows, shownMoment, shownSize, standing, type Backup, type Backups } from "@/lib/backups";
import { deviceZone } from "@/lib/visits";
import { DownloadBox, KeyBox, RestoreBox } from "./backup-boxes";
import { PrimaryButton, QuietButton } from "./ui";

type Open = { box: "key" } | { box: "download"; backup: Backup } | { box: "restore"; backup?: Backup };

/** While a backup or a restore is going on, the page asks this often whether it has ended. */
const ASK_EVERY = 1500;

export function BackupsPanel() {
  // Times are kept in UTC and shown on the clock of the device, wherever it is.
  const [zone] = useState(deviceZone);
  const [state, setState] = useState<Backups>();
  const [problem, setProblem] = useState<string>();
  const [open, setOpen] = useState<Open>();
  const restoring = useRef(false);

  const take = useCallback((now: Backups) => {
    // What visitors see was replaced, so the pages kept for speed are dropped.
    if (restoring.current && now.working === null && now.lastRestore?.ok) void showChanges();
    restoring.current = now.working === "restore";
    setState(now);
    setProblem(undefined);
  }, []);
  const fail = useCallback(() => setProblem("The backups can't be loaded. Reload the page to try again."), []);
  const load = () => adminFetch<Backups>("/backups").then(take, fail);

  useEffect(() => {
    adminFetch<Backups>("/backups").then(take, fail);
  }, [take, fail]);

  const working = state?.working ?? null;
  useEffect(() => {
    if (working === null) return;
    const timer = setInterval(() => adminFetch<Backups>("/backups").then(take, fail), ASK_EVERY);
    return () => clearInterval(timer);
  }, [working, take, fail]);

  if (!state) {
    return problem ? (
      <p role="alert" className="text-red-300">
        {problem}
      </p>
    ) : (
      <p role="status">Loading…</p>
    );
  }

  const close = () => setOpen(undefined);
  const boxes = (
    <>
      {open?.box === "key" && (
        <KeyBox
          replacing={state.key.set}
          onClose={close}
          onDone={() => {
            close();
            void load();
          }}
        />
      )}
      {open?.box === "download" && <DownloadBox backup={open.backup} onClose={close} />}
      {open?.box === "restore" && (
        <RestoreBox
          backup={open.backup}
          pieceBytes={state.pieceBytes}
          mostBytes={state.mostBytes}
          onClose={close}
          onStarted={() => {
            close();
            restoring.current = true;
            void load();
          }}
        />
      )}
    </>
  );

  if (!state.key.set) {
    return (
      <div className="pb-24">
        <section className="max-w-170 border border-gold/35 px-6 py-5.5">
          <h2 className="mb-2 font-display text-[1.1875rem] font-medium">Backups start with a backup key</h2>
          <p className="mb-2 text-ash">
            Every backup is locked, and only your backup key opens it. Arkos keeps the half that locks and never the key itself, so nobody who gets into the server can open a backup.
          </p>
          <p className="mb-4.5 text-ash">The key is made once, and you save it in your password manager.</p>
          <PrimaryButton className="inline-flex items-center gap-2" onClick={() => setOpen({ box: "key" })}>
            <KeyRound aria-hidden size={18} strokeWidth={1.75} />
            Create the backup key
          </PrimaryButton>
        </section>
        {boxes}
      </div>
    );
  }

  const { headline, bad, next } = standing(state, zone);
  const news = restoreNews(state.lastRestore, zone);
  const list = rows(state);
  const backUp = async () => {
    try {
      await adminFetch("/backups/now", { method: "POST" });
    } catch {
      setProblem("The backup couldn't be started. Try again.");
    }
    await load();
  };

  return (
    <div className="pb-24">
      {news && working === null && (
        <p role="status" className={`mb-5 flex max-w-205 items-start gap-2.5 border px-3.5 py-2.5 text-sm ${news.ok ? "border-gold/35 bg-amber/6" : "border-red-400/50 text-red-200"}`}>
          {news.ok ? <Check aria-hidden size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-amber" /> : <TriangleAlert aria-hidden size={18} strokeWidth={1.75} className="mt-0.5 shrink-0" />}
          <span>{news.text}</span>
        </p>
      )}

      <div className="mb-5.5 flex flex-wrap items-center gap-x-6 gap-y-3.5">
        <div aria-live="polite" className="min-w-65 flex-1">
          <p className={`font-display text-[1.1875rem] font-medium ${bad ? "text-red-300" : ""}`}>{headline}</p>
          <p className="mt-0.5 text-sm text-ash">{next}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <QuietButton disabled={working !== null} className="inline-flex items-center gap-2" onClick={() => setOpen({ box: "restore" })}>
            <Upload aria-hidden size={16} />
            Restore from a file
          </QuietButton>
          <PrimaryButton disabled={working !== null} className="inline-flex items-center gap-2" onClick={backUp}>
            {working === "backup" && <LoaderCircle aria-hidden size={18} strokeWidth={1.75} className="animate-spin" />}
            Back up now
          </PrimaryButton>
        </div>
      </div>
      {problem && (
        <p role="alert" className="mb-4 text-red-300">
          {problem}
        </p>
      )}

      {list.length === 0 ? (
        <p className="border-t border-gold/15 py-8.5 text-ash">Backups will be listed here.</p>
      ) : (
        <>
          {/* A phone gets this list. A window a little wider keeps the table below and scrolls it sideways. */}
          <ul aria-label="Backups, newest first" className="sm:hidden">
            {list.map((row) => (
              <li key={`${row.at} ${row.backup?.name ?? "failed"}`} className={`border-t border-gold/15 py-3 ${row.backup ? "" : "text-red-300"}`}>
                <time dateTime={row.at}>{shownMoment(row.at, zone)}</time>
                {row.backup ? (
                  <>
                    <p className="text-[0.8125rem] text-ash">
                      {BY_NAMES[row.by]}, version {row.backup.version}, {row.backup.photos.toLocaleString("en")} {row.backup.photos === 1 ? "photo" : "photos"}, {shownSize(row.backup.size)}
                    </p>
                    <p className="mt-2.5">
                      <RowButton icon={Download} label="Download" of={row.at} zone={zone} onClick={() => setOpen({ box: "download", backup: row.backup })} />
                      <RowButton icon={RotateCcw} label="Restore" of={row.at} zone={zone} disabled={working !== null} onClick={() => setOpen({ box: "restore", backup: row.backup })} />
                    </p>
                  </>
                ) : (
                  <p className="text-[0.8125rem]">
                    {BY_NAMES[row.by]}, failed after 3 tries: {row.reason}.
                  </p>
                )}
              </li>
            ))}
          </ul>
          <div className="max-sm:hidden max-[799px]:overflow-x-auto">
            <table className="w-full border-collapse text-[0.9375rem] tabular-nums max-[799px]:min-w-175">
              <caption className="sr-only">Backups, newest first</caption>
              <thead>
                <tr className="text-left text-[0.8125rem] text-ash *:pt-2.5 *:pr-4.5 *:pb-2 *:font-normal *:whitespace-nowrap *:last:pr-0">
                  <th scope="col">Made</th>
                  {/* Wide enough for "Before a restore", so the columns stand still whatever the list holds. */}
                  <th scope="col" className="min-w-32.5">
                    By
                  </th>
                  <th scope="col">Version</th>
                  <th scope="col" className="text-right">
                    Photos
                  </th>
                  <th scope="col" className="text-right">
                    Size
                  </th>
                  <th scope="col">
                    <span className="sr-only">What to do with it</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((row) =>
                  row.backup ? (
                    <tr key={row.backup.name} className="border-t border-gold/15 *:py-2.25 *:pr-4.5 *:whitespace-nowrap *:last:pr-0">
                      <td>
                        <time dateTime={row.at}>{shownMoment(row.at, zone)}</time>
                      </td>
                      <td>{BY_NAMES[row.by]}</td>
                      <td>{row.backup.version}</td>
                      <td className="text-right">{row.backup.photos.toLocaleString("en")}</td>
                      <td className="text-right">{shownSize(row.backup.size)}</td>
                      <td className="text-right">
                        <RowButton icon={Download} label="Download" of={row.at} zone={zone} onClick={() => setOpen({ box: "download", backup: row.backup })} />
                        <RowButton icon={RotateCcw} label="Restore" of={row.at} zone={zone} disabled={working !== null} onClick={() => setOpen({ box: "restore", backup: row.backup })} />
                      </td>
                    </tr>
                  ) : (
                    <tr key={`failed ${row.at}`} className="border-t border-gold/15 text-red-300 *:py-2.25 *:pr-4.5 *:last:pr-0">
                      <td className="whitespace-nowrap">
                        <time dateTime={row.at}>{shownMoment(row.at, zone)}</time>
                      </td>
                      <td className="whitespace-nowrap">{BY_NAMES[row.by]}</td>
                      <td colSpan={4}>Failed after 3 tries: {row.reason}.</td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="mt-7.5 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-gold/15 pt-4.5 text-sm text-ash">
        <p className="flex max-w-155 min-w-65 flex-1 items-start gap-2.5">
          <LockKeyhole aria-hidden size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-amber" />
          <span>Every file is locked. Only your backup key opens it, and Arkos doesn&apos;t have that key.</span>
        </p>
        <QuietButton className="inline-flex items-center gap-2 text-ivory" onClick={() => setOpen({ box: "key" })}>
          <KeyRound aria-hidden size={16} />
          Change the key
        </QuietButton>
      </div>
      {boxes}
    </div>
  );
}

/** A button in a backup's row. Its full name says which backup it is for, for someone who doesn't see the row. */
function RowButton({ icon: Icon, label, of, zone, disabled, onClick }: { icon: typeof Download; label: string; of: string; zone: string; disabled?: boolean; onClick: () => void }) {
  return (
    <QuietButton disabled={disabled} aria-label={`${label} the backup of ${shownMoment(of, zone)}`} className="ml-2 inline-flex items-center gap-2 px-2.5! py-1.5! first:ml-0" onClick={onClick}>
      <Icon aria-hidden size={16} />
      {label}
    </QuietButton>
  );
}

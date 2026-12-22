import { Check, Copy, Download, Upload, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { adminFetch, AdminError, saveFile } from "@/lib/admin-api";
import { check, isWholeKey, kindOf, lockedFile, makeKey, open, replace, shownMoment, shownSize, upload, WrongKey, type Backup, type Summary } from "@/lib/backups";
import { Field, IconButton, PrimaryButton, QuietButton } from "./ui";

/** A box over the page, for one thing that needs the user's whole attention. Escape and the cross close it. */
function Box({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    if (!box.current?.open) box.current?.showModal();
  }, []);
  return (
    <dialog
      ref={box}
      aria-labelledby={id}
      onClose={onClose}
      className="m-auto mt-[8vh] max-h-[calc(100dvh-4rem)] w-[calc(100%-2rem)] max-w-140 overflow-y-auto border border-gold/35 bg-board px-6 pt-5.5 pb-6 text-ivory backdrop:bg-black/65"
    >
      <div className="mb-3.5 flex items-start justify-between gap-4">
        <h2 id={id} className="pt-1 font-display text-xl font-medium">
          {title}
        </h2>
        <div className="-mt-2.5 -mr-3.5 shrink-0">
          <IconButton icon={X} label="Close" onClick={onClose} />
        </div>
      </div>
      {children}
    </dialog>
  );
}

const KEY_HINT = "Stays in this browser. It isn't sent to Arkos.";

function KeyField({ value, onChange, error, disabled }: { value: string; onChange: (value: string) => void; error?: string; disabled?: boolean }) {
  return (
    <Field
      label="Backup key"
      type="password"
      autoComplete="off"
      spellCheck={false}
      placeholder="AGE-SECRET-KEY-PQ-1…"
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      hint={KEY_HINT}
      error={error}
    />
  );
}

function CodeField({ value, onChange, error }: { value: string; onChange: (value: string) => void; error?: string }) {
  return (
    <div className="max-w-64 [&_input]:tracking-[0.2em] [&_input]:tabular-nums">
      <Field
        label="Code from your authenticator app"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        placeholder="000000"
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, ""))}
        error={error}
      />
    </div>
  );
}

function Ends({ children }: { children: ReactNode }) {
  return <div className="mt-5.5 flex flex-wrap items-center justify-end gap-2.5">{children}</div>;
}

const wrongCode = (error: unknown) => (error instanceof AdminError && error.status === 422 ? error.problems.find(({ field }) => field === "code")?.message : undefined);

const BUSY = "A backup or a restore is going on. Try again when it has ended.";

/**
 * Makes the backup key and has the user prove it is saved. The key is made here in the browser; the server only ever
 * gets the half that locks. The server asks for the authenticator code, for the first key too: being signed in is not
 * enough to decide who can open the backups. With `replacing`, a key exists already.
 */
export function KeyBox({ replacing, onClose, onDone }: { replacing: boolean; onClose: () => void; onDone: () => void }) {
  const [made, setMade] = useState<{ key: string; lock: string }>();
  const [started, setStarted] = useState(!replacing);
  const [pasted, setPasted] = useState("");
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState<{ code?: string; other?: string }>({});
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!started) return;
    let current = true;
    makeKey().then(
      (key) => current && setMade(key),
      () => current && setProblem({ other: "The key couldn't be made in this browser. Reload the page to try again." }),
    );
    return () => {
      current = false;
    };
  }, [started]);

  const same = made !== undefined && pasted.trim().toUpperCase() === made.key;
  const send = async () => {
    if (!made) return;
    setSending(true);
    try {
      await adminFetch("/backups/key", { json: { recipient: made.lock, code } });
      onDone();
    } catch (error) {
      setProblem(wrongCode(error) ? { code: wrongCode(error) } : { other: "The key couldn't be saved. Try again." });
      setSending(false);
    }
  };

  if (!started) {
    return (
      <Box title="Change the backup key" onClose={onClose}>
        <p className="mb-2.5 text-[0.9375rem]">A new key is made and shown once, like the first one.</p>
        <p className="text-sm text-ash">Backups made from then on open only with the new key. The ones made before still need the old key, so keep both until those are gone, 30 days later.</p>
        <Ends>
          <QuietButton onClick={onClose}>Cancel</QuietButton>
          <PrimaryButton onClick={() => setStarted(true)}>Make a new key</PrimaryButton>
        </Ends>
      </Box>
    );
  }

  return (
    <Box title={replacing ? "Your new backup key" : "Your backup key"} onClose={onClose}>
      <p className="text-[0.9375rem]">Save this key in your password manager now. It is shown only this once, and Arkos doesn&apos;t keep it.</p>
      <div className="mt-3.5 mb-1.5 flex items-stretch gap-2.5">
        <code data-testid="backup-key" className="min-w-0 flex-1 border border-gold/35 bg-ink px-3 py-2.5 font-mono text-sm break-all text-amber">
          {made?.key ?? "Making the key…"}
        </code>
        {/* A browser copies only at a secure address, and staging at home isn't one for a phone. The key can be marked and copied there. */}
        <QuietButton
          disabled={!made}
          className={`inline-flex items-center gap-2 ${navigator.clipboard ? "" : "hidden"}`}
          onClick={() => made && navigator.clipboard.writeText(made.key).then(() => setCopied(true), () => setCopied(false))}
        >
          {copied ? <Check aria-hidden size={16} /> : <Copy aria-hidden size={16} />}
          {copied ? "Copied" : "Copy"}
        </QuietButton>
      </div>
      <p className="mb-4 text-sm text-ash">Without it nobody can open a backup, not even you. A lost key can&apos;t be brought back.</p>
      <Field
        label="Paste the key here, to show that it is saved"
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={pasted}
        onChange={(event) => setPasted(event.target.value)}
        error={pasted.trim() && !same ? "That isn't the key above." : undefined}
      />
      <div className="mt-4">
        <CodeField value={code} onChange={setCode} error={problem.code} />
      </div>
      {problem.other && (
        <p role="alert" className="mt-3 text-sm text-red-300">
          {problem.other}
        </p>
      )}
      <Ends>
        <QuietButton onClick={onClose}>Cancel</QuietButton>
        <PrimaryButton disabled={!same || sending || code.length !== 6} onClick={send}>
          {replacing ? "Use the new key" : "Start the backups"}
        </PrimaryButton>
      </Ends>
    </Box>
  );
}

/** One backup, as it lies in storage (locked) or opened with the key in this browser. */
export function DownloadBox({ backup, onClose }: { backup: Backup; onClose: () => void }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState<"locked" | "opened">();
  const [problem, setProblem] = useState<{ key?: string; other?: string }>({});

  const save = async (opened: boolean) => {
    setBusy(opened ? "opened" : "locked");
    setProblem({});
    try {
      const locked = await lockedFile(backup.name);
      saveFile(opened ? await open(locked, key) : locked, opened ? backup.name.replace(/\.age$/, "") : backup.name);
    } catch (error) {
      setProblem(error instanceof WrongKey ? { key: "This key doesn't open this backup." } : { other: "The file couldn't be fetched. Try again." });
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <Box title={`Backup of ${shownMoment(backup.madeAt)}`} onClose={onClose}>
      <div className="grid gap-3">
        <section className="border border-gold/15 px-4 py-3.5">
          <h3 className="mb-1 font-display font-medium">Locked file</h3>
          <p className="mb-2.5 text-sm text-ash">To keep somewhere safe. It opens only with your backup key. {shownSize(backup.size)}.</p>
          <QuietButton disabled={!!busy} className="inline-flex items-center gap-2" onClick={() => save(false)}>
            <Download aria-hidden size={16} />
            Download the locked file
          </QuietButton>
        </section>
        <section className="border border-gold/15 px-4 py-3.5">
          <h3 className="mb-1 font-display font-medium">Opened zip</h3>
          <p className="mb-2.5 text-sm text-ash">To look inside: one file per table, and the photos. It is opened in this browser and is not protected, so delete it after use.</p>
          <KeyField value={key} onChange={setKey} error={problem.key} />
          <QuietButton disabled={!!busy || !isWholeKey(key)} className="mt-3 inline-flex items-center gap-2" onClick={() => save(true)}>
            <Download aria-hidden size={16} />
            {busy === "opened" ? "Opening…" : "Download the opened zip"}
          </QuietButton>
        </section>
      </div>
      {problem.other && (
        <p role="alert" className="mt-3 text-sm text-red-300">
          {problem.other}
        </p>
      )}
    </Box>
  );
}

const WHAT: [string, string][] = [
  ["Replaced", "Homepage, Resume, About, Projects, Changelog, Contact, the photos, the trackers' numbers and settings."],
  ["Kept", "Your Admin sign-in, the backup key, every log entry (missing ones are added) and the higher number of each visit count."],
  ["First", "A backup of the site as it is now is made, so this can be taken back."],
];

type Ready = { id: string; summary: Summary };

/**
 * Puts a backup in place of the site's content: one from the list, or a file from the computer. The backup is opened here
 * with the key, sent to the server and checked there. Only then, with the authenticator code, is anything replaced.
 */
export function RestoreBox({ backup, pieceBytes, mostBytes, onClose, onStarted }: { backup?: Backup; pieceBytes: number; mostBytes: number; onClose: () => void; onStarted: () => void }) {
  const [file, setFile] = useState<File>();
  /** A file from the computer may be an opened zip already, which needs no key. */
  const [kind, setKind] = useState<"locked" | "opened">(backup ? "locked" : "opened");
  const [key, setKey] = useState("");
  const [code, setCode] = useState("");
  const [share, setShare] = useState<number>();
  const [ready, setReady] = useState<Ready>();
  const [problem, setProblem] = useState<{ file?: string; key?: string; code?: string; other?: string }>({});
  const [starting, setStarting] = useState(false);
  const fileId = useId();
  /** Counts the tries, so that an answer to an earlier one never shows under a later one. */
  const tries = useRef(0);
  useEffect(() => () => void tries.current++, []);

  // As soon as the backup and its key are both there, it is opened, sent and checked. Nothing is replaced by that.
  const prepare = async (chosen: File | undefined, chosenKind: "locked" | "opened", typedKey: string) => {
    const mine = ++tries.current;
    const current = () => tries.current === mine;
    setReady(undefined);
    setProblem({});
    if ((!backup && !chosen) || (chosenKind === "locked" && !isWholeKey(typedKey))) return setShare(undefined);
    setShare(0);
    try {
      const locked = backup ? await lockedFile(backup.name) : chosen!;
      const zip = chosenKind === "opened" ? locked : await open(locked, typedKey);
      if (!current()) return;
      if (zip.size > mostBytes) {
        setShare(undefined);
        return setProblem({ file: `This backup is larger than ${shownSize(mostBytes)}, the most a restore takes here.` });
      }
      const id = await upload(zip, pieceBytes, (now) => current() && setShare(now));
      const summary = await check(id);
      if (!current()) return;
      setShare(undefined);
      setReady({ id, summary });
    } catch (error) {
      if (!current()) return;
      setShare(undefined);
      if (error instanceof WrongKey) setProblem({ key: "This key doesn't open this backup." });
      else if (error instanceof AdminError && error.status === 422) setProblem({ file: error.problems[0]?.message ?? "The file is not a backup." });
      else setProblem({ other: error instanceof AdminError && error.status === 409 ? BUSY : "The backup couldn't be sent. Try again." });
    }
  };

  const choose = async (chosen?: File) => {
    setReady(undefined);
    setProblem({});
    tries.current++;
    setShare(undefined);
    if (!chosen) return setFile(undefined);
    const found = await kindOf(chosen);
    if (found === "unknown") {
      setFile(undefined);
      return setProblem({ file: "This is not a backup file." });
    }
    setKind(found);
    setFile(chosen);
    void prepare(chosen, found, key);
  };

  const start = async () => {
    if (!ready) return;
    setStarting(true);
    try {
      await replace(ready.id, code, backup !== undefined);
      onStarted();
    } catch (error) {
      setStarting(false);
      if (wrongCode(error)) return setProblem({ code: wrongCode(error) });
      if (error instanceof AdminError && error.status === 422) return setProblem({ file: error.problems[0]?.message });
      setProblem({ other: error instanceof AdminError && error.status === 409 ? BUSY : error instanceof AdminError && error.status === 404 ? "The backup is no longer waiting on the server. Close this box and start again." : "The restore couldn't be started. Try again." });
    }
  };

  return (
    <Box title={backup ? `Restore the backup of ${shownMoment(backup.madeAt)}` : "Restore from a file"} onClose={onClose}>
      {!backup && (
        <div className="mb-4">
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5 text-sm">
            <input id={fileId} type="file" onChange={(event) => choose(event.target.files?.[0])} className="peer sr-only" />
            <label
              htmlFor={fileId}
              className="inline-flex cursor-pointer items-center gap-2 border border-gold/35 px-3 py-2 transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-amber hover:border-gold hover:text-amber"
            >
              <Upload aria-hidden size={16} />
              Choose a backup file
            </label>
            {file && (
              <span className="wrap-anywhere">
                {file.name}, {shownSize(file.size)}
              </span>
            )}
          </div>
          {problem.file && !ready && (
            <p role="alert" className="mt-2 text-sm text-red-300">
              {problem.file}
            </p>
          )}
          {file && kind === "opened" && <p className="mt-2 text-sm text-ash">This file is opened already, so it needs no key.</p>}
        </div>
      )}
      {(backup || kind === "locked") && (
        <KeyField
          value={key}
          onChange={(value) => {
            setKey(value);
            void prepare(file, kind, value);
          }}
          error={problem.key}
          disabled={share !== undefined}
        />
      )}
      {backup && problem.file && (
        <p role="alert" className="mt-2 text-sm text-red-300">
          {problem.file}
        </p>
      )}
      {share !== undefined && (
        <div className="mt-3.5">
          <div role="progressbar" aria-label="Sending the backup" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} className="h-1 bg-gold/15">
            <div className="h-full bg-amber transition-[width]" style={{ width: `${share * 100}%` }} />
          </div>
          <p role="status" className="mt-1.5 text-sm text-ash">
            {share < 1 ? `Opening and sending, ${Math.round(share * 100)}%` : "Checking it…"}
          </p>
        </div>
      )}
      {ready && (
        <p role="status" className="mt-4 flex items-start gap-2.5 border border-gold/35 bg-amber/6 px-3.5 py-2.5 text-sm">
          <Check aria-hidden size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-amber" />
          <span>
            Made on {shownMoment(ready.summary.madeAt)} by version {ready.summary.version}, with {ready.summary.photos.toLocaleString("en")} {ready.summary.photos === 1 ? "photo" : "photos"}.
            {ready.summary.older && " It is older than the site, so it is brought up to date first."}
          </span>
        </p>
      )}
      <dl className="mt-4 border-t border-gold/15 text-sm">
        {WHAT.map(([name, text]) => (
          <div key={name} className="grid grid-cols-[5.375rem_1fr] gap-2.5 border-b border-gold/15 py-2">
            <dt className="font-medium text-amber">{name}</dt>
            <dd className="text-ash">{text}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4">
        <CodeField value={code} onChange={setCode} error={problem.code} />
      </div>
      {problem.other && (
        <p role="alert" className="mt-3 text-sm text-red-300">
          {problem.other}
        </p>
      )}
      <Ends>
        <QuietButton onClick={onClose}>Cancel</QuietButton>
        <PrimaryButton disabled={!ready || code.length !== 6 || starting} onClick={start}>
          Replace the site&apos;s content
        </PrimaryButton>
      </Ends>
    </Box>
  );
}

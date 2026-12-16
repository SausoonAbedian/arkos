import type { Status } from "@/lib/status";

function Row({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div className="flex items-center justify-between gap-12">
      <dt className="text-ash">{label}</dt>
      <dd className="flex items-center gap-2">
        <span aria-hidden className={`size-2 rounded-full ${ok ? "bg-gold" : "bg-red-500"}`} />
        {ok ? "Running" : "Not responding"}
      </dd>
    </div>
  );
}

export function StatusPanel({ status }: { status: Status | null }) {
  return (
    <section aria-label="System status" className="rounded-xl border border-gold/25 bg-card px-6 py-5 text-sm">
      <dl className="space-y-3">
        <Row label="Website" ok />
        <Row label="Backend" ok={status !== null} />
        <Row label="Database" ok={status?.databaseReady ?? false} />
        <div className="flex justify-between gap-12 border-t border-gold/15 pt-3">
          <dt className="text-ash">Version</dt>
          <dd className="font-mono">{status?.version ?? "unknown"}</dd>
        </div>
      </dl>
    </section>
  );
}

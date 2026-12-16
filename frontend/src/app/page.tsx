import Image from "next/image";
import { connection } from "next/server";
import { Suspense } from "react";
import { StatusPanel } from "@/components/status-panel";
import { getStatus } from "@/lib/status";

async function LiveStatus() {
  await connection();
  return <StatusPanel status={await getStatus()} />;
}

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-10 px-6 py-16">
      <Image src="/arkos-crest.svg" alt="" width={320} height={320} priority unoptimized />
      <h1>
        <Image src="/arkos-wordmark.svg" alt="Arkos" width={288} height={50} priority unoptimized />
      </h1>
      <Suspense fallback={<p className="text-sm text-ash">Checking the system…</p>}>
        <LiveStatus />
      </Suspense>
    </main>
  );
}

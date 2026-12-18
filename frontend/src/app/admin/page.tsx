import type { Metadata } from "next";
import { headers } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { AdminApp } from "@/components/admin/admin-app";
import { isPhone } from "@/lib/phone";

export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } };

/** Admin on a computer, and a few words on a phone, which it isn't made for. The API turns phones away as well: proxy.ts. */
async function ForThisDevice() {
  if (!isPhone((await headers()).get("user-agent"))) return <AdminApp />;
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 px-6 text-center">
      <Image src="/arkos-mark.svg" alt="" width={56} height={56} unoptimized />
      <h1 className="text-3xl font-medium">Admin is for a computer</h1>
      <p className="max-w-sm text-ash">Open this page on a computer to sign in. The site itself works on a phone as usual.</p>
      <Link href="/" className="text-amber underline decoration-gold/50 underline-offset-4 hover:decoration-amber">
        Go to the homepage
      </Link>
    </main>
  );
}

export default function AdminPage() {
  return (
    <Suspense fallback={<main className="min-h-svh" aria-busy />}>
      <ForThisDevice />
    </Suspense>
  );
}

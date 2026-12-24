"use client";

import Image from "next/image";
import { useState, type FormEvent } from "react";
import { adminFetch, AdminError } from "@/lib/admin-api";
import { Field, PrimaryButton } from "./ui";

function explain(error: unknown, step: "password" | "code"): string {
  const status = error instanceof AdminError ? error.status : 0;
  if (status === 429) return "Too many tries. Wait a minute, then try again.";
  if (status !== 401) return "The server isn't answering. Try again in a moment.";
  return step === "password"
    ? "That email and password don't match."
    : "That code isn't right, or it has expired. Enter the one your app shows now. After 5 wrong codes, sign-in locks for 15 minutes.";
}

export function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [step, setStep] = useState<"password" | "code">("password");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError(undefined);
    try {
      await adminFetch(step === "password" ? "/sign-in" : "/sign-in/code", { json: fields });
      if (step === "password") setStep("code");
      else onSignedIn();
    } catch (reason) {
      setError(explain(reason, step));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative flex min-h-svh items-center justify-center overflow-clip px-5 py-12">
      <div
        aria-hidden
        className="absolute inset-0 bg-[url(/traces.svg)] bg-center bg-no-repeat opacity-35 mask-[radial-gradient(60%_70%_at_50%_50%,transparent_25%,black_60%,transparent)]"
      />
      <form key={step} onSubmit={submit} className="relative w-full max-w-sm space-y-5">
        <Image src="/arkos-wordmark.svg" alt="Arkos" width={173} height={30} unoptimized priority />
        <h1 className="pt-4 text-3xl font-medium">{step === "password" ? "Sign in" : "Enter your code"}</h1>
        {step === "password" ? (
          <>
            <Field label="Email" name="email" type="email" autoComplete="username" required autoFocus />
            <Field label="Password" name="password" type="password" autoComplete="current-password" required />
          </>
        ) : (
          <Field
            label="6-digit code from your authenticator app"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\s*(\d\s*){6}"
            title="6 digits"
            required
            autoFocus
          />
        )}
        <p role="alert" className="text-sm text-red-300 empty:hidden">
          {error}
        </p>
        <PrimaryButton type="submit" disabled={busy} className="w-full">
          {step === "password" ? "Continue" : "Sign in"}
        </PrimaryButton>
        {step === "code" && (
          <button type="button" onClick={() => setStep("password")} className="text-sm text-ash hover:text-amber">
            Use a different account
          </button>
        )}
      </form>
    </main>
  );
}

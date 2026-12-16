import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";

/** A throwaway account on the test copy of the site. It exists only in this run's memory. */
export type Account = { email: string; password: string; key: string };

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_MS = 30_000;

/** What an authenticator app does (RFC 6238). */
export function codeFor(key: string): string {
  const bits = [...key].map((c) => BASE32.indexOf(c).toString(2).padStart(5, "0")).join("");
  const secret = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / STEP_MS)));
  const hash = createHmac("sha1", secret).update(counter).digest();
  return String((hash.readUInt32BE(hash[19] & 0xf) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** Runs the same command a person would, in the local test site's container. */
export function createAccount(): Promise<Account> {
  const account: Account = { email: "admin@example.test", password: randomBytes(18).toString("base64url"), key: "" };
  return new Promise((resolve, reject) => {
    const docker = spawn("docker", ["compose", "exec", "-T", "api", "dotnet", "Arkos.Api.dll", "admin", "create"], { cwd: ".." });
    let output = "";
    docker.stderr.on("data", (data) => (output += data));
    docker.stdout.on("data", (data) => {
      output += data;
      const key = output.match(/type in this key: ([A-Z2-7 ]+)\r?\n/)?.[1].replaceAll(" ", "");
      if (key && !account.key) {
        account.key = key;
        docker.stdin.write(`${codeFor(key)}\n`);
      }
    });
    docker.on("error", reject);
    docker.on("close", (code) => (code === 0 ? resolve(account) : reject(new Error(output))));
    docker.stdin.write(`${account.email}\n${account.password}\n${account.password}\n`);
  });
}

export async function signIn(page: Page, { email, password, key }: Account) {
  await page.goto("/admin");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel(/6-digit code/).fill(codeFor(key));
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Sign out" }).waitFor();
}

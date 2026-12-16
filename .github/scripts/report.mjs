// Posts one plain-language comment on the pull request: each check's result, why it failed,
// or how many tests ran and what they covered. Updated in place on every run.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const { GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: runId, GITHUB_STEP_SUMMARY, PR_NUMBER, HEAD_SHA } = process.env;
const MARKER = "<!-- arkos-report -->";
const MAX_DETAIL = 600;

const gh = (path, ...args) => JSON.parse(execFileSync("gh", ["api", path, ...args], { encoding: "utf8" }));

const unescapeXml = (text) =>
  text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex, code) => String.fromCodePoint(parseInt(code, hex ? 16 : 10)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
// Only ever called with names written in this file.
// nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp
const attribute = (tag, name) => unescapeXml(tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? "");
// Test output is untrusted text: keep it inside a code block it can't close, and stop it from mentioning people.
const codeBlock = (text) => "```text\n" + text.trim().slice(0, MAX_DETAIL).replace(/```/g, "'''") + "\n```";
const plain = (text) => text.replace(/[<>&@`|\r\n]/g, " ").trim();

/** .NET results: Class.Test_name_in_words */
function readTrx(xml) {
  return [...xml.matchAll(/<UnitTestResult\b([^>]*?)(?:\/>|>([\s\S]*?)<\/UnitTestResult>)/g)].map(([, tag, body = ""]) => ({
    name: attribute(tag, "testName").replace(/^(?:\w+\.)+/, "").replaceAll("_", " "),
    failed: !["Passed", "NotExecuted"].includes(attribute(tag, "outcome")),
    skipped: attribute(tag, "outcome") === "NotExecuted",
    detail: unescapeXml(body.match(/<Message>([\s\S]*?)<\/Message>/)?.[1] ?? ""),
  }));
}

/** Vitest and Playwright results */
function readJunit(xml) {
  return [...xml.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)].map(([, tag, body = ""]) => ({
    name: attribute(tag, "name"),
    failed: /<(failure|error)\b/.test(body),
    skipped: /<skipped\b/.test(body),
    detail: unescapeXml(body.match(/<(?:failure|error)\b[^>]*>([\s\S]*?)<\/(?:failure|error)>/)?.[1] ?? ""),
  }));
}

function testsIn(folder) {
  const dir = join("results", folder);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true }).flatMap((file) => {
    if (file.endsWith(".trx")) return readTrx(readFileSync(join(dir, file), "utf8"));
    if (file.endsWith(".xml")) return readJunit(readFileSync(join(dir, file), "utf8"));
    return [];
  });
}

const CHECKS = [
  { job: "Backend tests", covers: "The API's logic, and the API running against a real database", results: "results-backend" },
  { job: "Frontend tests", covers: "Page components, code style and types", results: "results-frontend" },
  { job: "Whole-site tests", covers: "The complete site in a real browser, at desktop and phone size", results: "results-e2e" },
  { job: "Leaked secrets", covers: "Passwords and keys anywhere in the repository's history" },
  { job: "Vulnerable packages", covers: "Known security holes in packages this change adds" },
  { job: "Unsafe code", covers: "CodeQL's search for insecure code" },
];

/** The lines just before a job's first error, without GitHub's timestamps and colour codes. */
async function reason(job) {
  try {
    // Fetched directly, because gh won't output logs that contain colour codes.
    const response = await fetch(`https://api.github.com/repos/${repo}/actions/jobs/${job.id}/logs`, {
      headers: { Authorization: `Bearer ${process.env.GH_TOKEN}` },
    });
    if (!response.ok) return "";
    const lines = (await response.text())
      .split(/\r?\n/)
      .map((line) => line.replace(/^\uFEFF?\S+Z /, "").replace(/\x1b\[[0-9;]*m/g, ""));
    const error = lines.findIndex((line) => line.startsWith("##[error]"));
    const start = lines.findLastIndex((line, index) => index < error && line.startsWith("##[endgroup]")) + 1;
    return lines.slice(start, error).filter((line) => line.trim() && !/^\s+at /.test(line)).slice(-12).join("\n");
  } catch {
    return "";
  }
}

const jobs = gh(`repos/${repo}/actions/runs/${runId}/jobs?per_page=100`).jobs;
const reasons = new Map(
  await Promise.all(
    jobs.filter((job) => job.conclusion === "failure").map(async (job) => [job.id, await reason(job)]),
  ),
);

function openAlerts() {
  try {
    return gh(`repos/${repo}/code-scanning/alerts?ref=refs/pull/${PR_NUMBER}/merge&state=open&per_page=100`);
  } catch {
    return null; // Nothing has been analysed for this pull request yet.
  }
}

function describe(check) {
  const own = jobs.filter((job) => job.name.startsWith(check.job));
  const broken = own.filter((job) => job.conclusion !== "success");
  const tests = check.results ? testsIn(check.results) : [];
  const failedTests = tests.filter((test) => test.failed);
  const skipped = tests.filter((test) => test.skipped).length;
  const alerts = check.job === "Unsafe code" ? openAlerts() : [];
  const missing = Boolean(check.results) && tests.length === 0;
  const passed = own.length > 0 && broken.length === 0 && alerts?.length === 0 && !missing;

  let result;
  if (broken.length > 0 || own.length === 0) {
    result = failedTests.length > 0
      ? `${failedTests.length} of ${tests.length} tests failed`
      : broken.map((job) => {
          const step = job.steps?.find((s) => s.conclusion === "failure")?.name;
          return `${step ? `Stopped at "${plain(step)}"` : `Ended as "${job.conclusion}"`} ([log](${job.html_url}))`;
        }).join("; ") || "Did not run";
  } else if (missing) {
    result = "Passed, but its test results are missing";
  } else if (alerts === null) {
    result = "Scan ran, but its findings could not be read";
  } else if (alerts.length > 0) {
    result = `${alerts.length} finding(s)`;
  } else {
    result = tests.length > 0 ? `${tests.length - skipped} tests passed${skipped ? `, ${skipped} skipped` : ""}` : "Nothing found";
  }

  // A failed step that isn't a test, such as code style or a scan: show what it printed.
  const unexplained = failedTests.length > 0 ? [] : broken.filter((job) => reasons.get(job.id));
  const details = [
    ...unexplained.map((job) => `**${plain(job.name)}**\n\n${codeBlock(reasons.get(job.id))}`),
    ...failedTests.map((test) => `**${check.job}: ${plain(test.name)}**\n\n${codeBlock(test.detail || "No message")}`),
    ...(alerts ?? []).map((alert) => `**Unsafe code:** [${plain(alert.rule.description)}](${alert.html_url}) in \`${plain(alert.most_recent_instance.location.path)}\``),
  ];
  return { ...check, passed, result, tests, details };
}

const checks = CHECKS.map(describe);
const failing = checks.filter((check) => !check.passed);
const tested = checks.filter((check) => check.tests.length > 0);

const report = [
  MARKER,
  failing.length === 0 ? "## ✅ Every check passed" : `## ❌ Failed: ${failing.map((check) => check.job).join(", ")}`,
  "",
  "| | Check | Result | What it covers |",
  "| --- | --- | --- | --- |",
  ...checks.map((check) => `| ${check.passed ? "✅" : "❌"} | ${check.job} | ${check.result} | ${check.covers} |`),
  ...(failing.some((check) => check.details.length) ? ["", "### Why", "", failing.flatMap((check) => check.details).slice(0, 20).join("\n\n")] : []),
  ...(tested.length ? ["", "<details><summary>Every test that ran</summary>", ""] : []),
  ...tested.flatMap((check) => [
    `**${check.job}**`,
    "",
    ...check.tests.map((test) => `- ${test.failed ? "❌" : test.skipped ? "⏭️" : "✅"} ${plain(test.name)}`),
    "",
  ]),
  ...(tested.length ? ["</details>"] : []),
  "",
  `<sub>Commit ${HEAD_SHA.slice(0, 7)} · [full run](https://github.com/${repo}/actions/runs/${runId})</sub>`,
].join("\n").slice(0, 60_000);

appendFileSync(GITHUB_STEP_SUMMARY, report);
const previous = gh(`repos/${repo}/issues/${PR_NUMBER}/comments?per_page=100`)
  .find((comment) => comment.user.login === "github-actions[bot]" && comment.body.startsWith(MARKER));
if (previous) gh(`repos/${repo}/issues/comments/${previous.id}`, "-X", "PATCH", "-f", `body=${report}`);
else gh(`repos/${repo}/issues/${PR_NUMBER}/comments`, "-f", `body=${report}`);

// node scripts/check.mjs            Runs every check on this machine, for what is committed right now.
// node scripts/check.mjs secrets    Only looks for passwords and keys. The pre-push hook does this.
// node scripts/check.mjs report     Tells GitHub that the last commit passed. GitHub merges nothing into dev without that.
//                                   Push first: GitHub has to know the commit. A check of a pushed commit reports by itself.
// node scripts/check.mjs level 2 "card by card"
//                                   Runs what a change of that level needs. The words pick the whole-site tests by name.
//   level 1  settings, documents: passwords and keys
//   level 2  the look or the texts of one page: also the frontend tests, and the whole-site tests with these words
//   level 3  how one feature works: also the backend tests and the search for unsafe code. Words are optional here
// Admin's whole-site tests build on each other and save what the other tests' pages show, so levels 2 to 4 always run all of those.
//   level 4  shared parts, and every release: everything, the same as without a level
//
// The whole-site tests have their own copy of the site (arkos-check, port 3200), removed afterwards when they pass.
// The result is kept in .checks, under the commit it belongs to. Needs Docker, .NET and Node, and gh to report.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const [first, second, words] = process.argv.slice(2);
const level = first === undefined ? 4 : first === "level" ? Number(second) : undefined;
const only = level === undefined ? first : undefined;
const filter = (level === 2 || level === 3) && words ? ` -- --project=desktop --project=phone -g "${words}"` : level === 3 ? " -- --project=admin" : "";

/** Tells GitHub that this commit passed. The "Protect dev" rule there asks for a status with exactly this name. */
function report(commit) {
  const folder = join(root, ".checks");
  const tree = git("rev-parse", `${commit}^{tree}`);
  const levels = (existsSync(folder) ? readdirSync(folder) : [])
    .filter((file) => file.endsWith(".json"))
    .map((file) => JSON.parse(readFileSync(join(folder, file), "utf8")))
    .filter((result) => result.passed && result.tree === tree)
    .map((result) => result.level ?? 4);
  if (!levels.length) {
    console.error(`No check has passed for ${commit.slice(0, 7)}, so there is nothing to report. Run: node scripts/check.mjs level <1-4>`);
    return false;
  }
  const description = `Level ${Math.max(...levels)} passed on the owner's PC`;
  try {
    execFileSync("gh", ["api", `repos/{owner}/{repo}/statuses/${commit}`, "-f", "state=success", "-f", "context=Checked on the PC", "-f", `description=${description}`, "--silent"], { cwd: root, stdio: ["ignore", "ignore", "pipe"], encoding: "utf8" });
  } catch (error) {
    console.error(`GitHub wasn't told: ${(error.stderr || error.message).trim()}\nPush the commit, then run: node scripts/check.mjs report`);
    return false;
  }
  console.log(`GitHub knows: ${description} for ${commit.slice(0, 7)}.`);
  return true;
}
if (first === "report") process.exit(report(git("rev-parse", "HEAD")) ? 0 : 1);

/** The tests' own copy of the site, so that they never touch staging, a preview or the local copy. */
const COPY = { COMPOSE_PROJECT_NAME: "arkos-check", ARKOS_PORT: "3200", ARKOS_DB_PORT: "5434" };

/** Runs one command and returns everything it wrote. Commands are fixed text, so nothing from outside gets into a shell. */
function run(command, folder = ".") {
  // nosemgrep: javascript.lang.security.audit.spawn-shell-true.spawn-shell-true
  const child = spawn(command, { cwd: join(root, folder), shell: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...COPY, FORCE_COLOR: "0", NO_COLOR: "1" } });
  return new Promise((resolve) => {
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (text) => (output += text));
    const end = (ok) => resolve({ ok, output: output.replace(/\u001b\[[0-9;]*m/g, "") });
    child.on("error", (error) => {
      output += error;
      end(false);
    });
    child.on("close", (status) => end(status === 0));
  });
}

/** Runs commands until one fails. `detail` finds the number worth showing in the output of the last. */
async function all(commands, detail) {
  let output = "";
  for (const [command, folder] of commands) {
    const result = await run(command, folder);
    output = result.output;
    if (!result.ok) return { ok: false, detail: `Failed: ${command}`, output };
  }
  return { ok: true, detail: detail(output), output };
}

const RULES = ["default", "security-audit", "csharp", "typescript", "react", "github-actions", "dockerfile", "docker-compose"];
const site = "docker compose -f compose.yaml -f compose.test.yaml";

const checks = {
  secrets: {
    name: "Leaked secrets",
    covers: "Passwords and keys anywhere in the repository's history",
    run: () =>
      all(
        [
          [
            `docker run --rm -v "${root}:/repo:ro" zricethezav/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f git /repo --redact --no-banner`,
          ],
        ],
        () => "Nothing found",
      ),
  },
  unsafe: {
    name: "Unsafe code",
    covers: "Known dangerous patterns in the C#, TypeScript, Docker and GitHub files",
    // Nothing is sent anywhere. Only the rules are downloaded, so that new dangers are known about.
    run: () =>
      all(
        [
          [
            `docker run --rm -v "${root}:/src:ro" semgrep/semgrep:1.189.0@sha256:2408c330d17e5454690bb878ecbe48161ca20dca131c763128f0dc4b01e27d40 semgrep scan --error --quiet --metrics=off --disable-version-check ${RULES.map((rules) => `--config p/${rules}`).join(" ")} --config /src/scripts/unsafe-code.yml --exclude private --exclude design /src`,
          ],
        ],
        () => "Nothing found",
      ),
  },
  packages: {
    name: "Vulnerable packages",
    covers: "Known security holes in every package in use",
    run: async () => {
      const result = await all([["npm audit --audit-level=moderate", "frontend"], ["dotnet restore --locked-mode", "backend"], ["dotnet list package --vulnerable --include-transitive --format json", "backend"]], () => "Nothing found");
      // This command succeeds even when it finds something.
      return result.ok && /"severity"/.test(result.output) ? { ...result, ok: false, detail: "A .NET package has a known security hole" } : result;
    },
  },
  backend: {
    name: "Backend tests",
    covers: "The API's logic, and the API running against a real database",
    run: () => all([["dotnet test -c Release", "backend"]], (output) => `${output.match(/succeeded: (\d+)/)?.[1]} tests passed`),
  },
  frontend: {
    name: "Frontend tests",
    covers: "Page components, code style and types",
    run: () =>
      all([["npm ci", "frontend"], ["npm run lint", "frontend"], ["npm run typecheck", "frontend"], ["npm test", "frontend"]], (output) => `${output.match(/Tests\s+(\d+) passed/)?.[1]} tests passed`),
  },
  site: {
    name: "Whole-site tests",
    covers: "The complete site in a real browser, at desktop and phone size",
    // Starts from nothing. After a failure the copy stays, to look at what went wrong.
    run: async () => {
      const result = await all(
        [[`${site} down --volumes --remove-orphans`], [`${site} up --build --wait`], ["npx playwright install chromium", "frontend"], [`npm run e2e${filter}`, "frontend"]],
        (output) => `${output.match(/(\d+) passed/)?.[1]} tests passed${output.includes(" skipped") ? `, ${output.match(/(\d+) skipped/)[1]} skipped` : ""}`,
      );
      if (result.ok) await run(`${site} down --volumes --remove-orphans`);
      return result;
    },
  },
};

if (only && !Object.hasOwn(checks, only)) {
  console.error(`There is no check called "${only}". Choose one of: ${Object.keys(checks).join(", ")}`);
  process.exit(2);
}
const levels = { 1: ["secrets"], 2: ["secrets", "frontend", "site"], 3: ["secrets", "unsafe", "backend", "frontend", "site"], 4: Object.keys(checks) };
if (!only && !levels[level]) {
  console.error("Choose a level from 1 to 4.");
  process.exit(2);
}
// These words reach a shell, so only plain ones are let through.
if ((level === 2 || (level === 3 && words !== undefined)) && !/^[\w |-]*\w[\w |-]*$/.test(words ?? "")) {
  console.error(`Level ${level} needs words from the names of the homepage's whole-site tests to run, in plain letters. For example: level ${level} "card by card"`);
  process.exit(2);
}
if (!only && git("status", "--porcelain")) {
  console.error("Commit your changes first, so that what is checked is what gets merged.");
  process.exit(2);
}

const commit = git("rev-parse", "HEAD");
const wanted = only ? [only] : levels[level];
const results = [];
async function perform(key) {
  const { name, covers, run: check } = checks[key];
  const started = Date.now();
  const { ok, detail, output } = await check();
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(`${name}: ${ok ? "passed" : "FAILED"}: ${detail} (${seconds} s)`);
  if (!ok) console.log(`\n${output.trim().split("\n").slice(-60).join("\n")}\n`);
  results[wanted.indexOf(key)] = { name, covers, ok, detail, seconds };
}

// Side by side, except for two that use the same .NET files. The whole-site tests come last and alone: they measure
// animations and scrolling, which a busy machine disturbs.
const lanes = [["secrets"], ["unsafe"], ["packages", "backend"], ["frontend"]];
console.log(`Running: ${wanted.map((key) => checks[key].name).join(", ")}`);
await Promise.all(
  lanes.map(async (lane) => {
    for (const key of lane) if (wanted.includes(key)) await perform(key);
  }),
);
if (wanted.includes("site")) await perform("site");

const passed = results.every(({ ok }) => ok);
if (!only) {
  if (git("status", "--porcelain") || git("rev-parse", "HEAD") !== commit) {
    console.error("The files changed while the checks ran, so the result doesn't count. Run them again.");
    process.exit(2);
  }
  mkdirSync(join(root, ".checks"), { recursive: true });
  // The tree is the content itself. A squashed merge is another commit with the same one.
  writeFileSync(join(root, ".checks", `${commit}.json`), JSON.stringify({ commit, tree: git("rev-parse", "HEAD^{tree}"), at: new Date().toISOString(), level, words: filter ? (words ?? "Admin") : undefined, passed, results }, null, 2));
  // Before the push GitHub doesn't know the commit yet.
  const pushed = passed && git("branch", "--remotes", "--contains", commit);
  console.log(passed ? `\n${level === 4 ? "Every check" : `Level ${level}`} passed for ${commit.slice(0, 7)}.` : "\nAt least one check failed.");
  if (pushed) report(commit);
  else if (passed) console.log("After the push, tell GitHub: node scripts/check.mjs report");
}
process.exit(passed ? 0 : 1);

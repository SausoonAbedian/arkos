// Answers like Azure Monitor, for the test copy's Performance page: in the same shape, with the same limits.
// With a folder of answers that were once saved from the real Azure (/azure-answers, only on the owner's PC) it plays those
// back, moved in time so that they end now. Without one the numbers are made up, the same on every run.
import { existsSync, readFileSync } from "node:fs";

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const SAVED = process.env.AZURE_ANSWERS ?? "/azure-answers";
const STRETCHES = { PT1M: 1, PT5M: 5, PT15M: 15, PT30M: 30, PT1H: 60, PT6H: 360, PT12H: 720, P1D: 1440 };
const PARTS = ["2xx", "3xx", "4xx", "0xx", "5xx"];
const UNITS = { Requests: "Count", ResponseTime: "MilliSeconds", UsageNanoCores: "NanoCores", WorkingSetBytes: "Bytes", cpu_percent: "Percent", memory_percent: "Percent", cpu_credits_remaining: "Count" };
const stamp = (time) => new Date(time).toISOString().replace(".000Z", "Z");

/**
 * The made-up site: quiet, with one busy minute 90 minutes ago in which some requests failed, and six minutes without numbers.
 * The busy minute is the same on every run: 412 requests to the website, 21 not found, 24 failed, answered in 2,356 ms.
 * It is counted from the minute this file started, not from each question, so that it stays the same minute while the clock
 * moves on: a page that asks twice, just before and just after a minute's edge, must find it in the same place.
 */
const BUSY = 90;
const STARTED = Math.floor(Date.now() / MINUTE) * MINUTE;
const KINDS = ["total", "average", "maximum", "minimum"];
function noise(minute, salt) {
  let x = Math.imul(minute + salt * 7919, 2654435761) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519) >>> 0;
  return ((x ^ (x >>> 13)) >>> 0) / 4294967296;
}
function madeUp(resource, name, part, time, now) {
  const [minute, ago, sinceBusy] = [time / MINUTE, (now - time) / MINUTE, (time - STARTED) / MINUTE + BUSY];
  // Azure writes a 0 for the requests of any minute, also of one it never measured.
  if (name === "Requests") {
    const peak = sinceBusy === 0 ? 1 : sinceBusy === 1 ? 0.4 : 0;
    const usual = noise(minute, 1) < 0.6 ? 0 : Math.ceil(noise(minute, 2) * 6);
    const all = peak === 1 ? (resource === "web" ? 412 : 290) : resource === "web" ? usual + Math.round(peak * 400) : Math.ceil(usual / 2) + Math.round(peak * 288);
    const counts = { "2xx": all, "3xx": 0, "4xx": 0, "0xx": 0, "5xx": 0 };
    if (resource === "web") Object.assign(counts, { "4xx": Math.round(peak * 21), "5xx": Math.round(peak * 24), "3xx": usual > 4 ? 1 : 0 });
    else Object.assign(counts, { "5xx": Math.round(peak * 8) });
    counts["2xx"] = Math.max(0, all - counts["3xx"] - counts["4xx"] - counts["5xx"]);
    const total = part ? counts[part] : all;
    return { total, average: total, maximum: total, minimum: total };
  }
  // The newest two minutes haven't arrived yet, six minutes were lost, and three days ago the site didn't exist.
  if (ago < 2 || (ago >= 200 && ago < 206) || ago > 3 * 1440) return {};
  const busy = sinceBusy === 0 ? 1 : sinceBusy === 1 ? 0.4 : 0;
  const value = (number) => ({ total: number, average: number, maximum: number, minimum: number });
  if (name === "ResponseTime") {
    const asked = madeUp(resource, "Requests", null, time, now).total > 0;
    if (busy === 1) return value(resource === "web" ? 2356 : 1512);
    return asked ? value(Math.round((resource === "web" ? 40 : 14) + noise(minute, 3) * 30 + busy * (resource === "web" ? 2300 : 1500))) : {};
  }
  if (name === "UsageNanoCores") return value(Math.round((busy === 1 ? (resource === "web" ? 0.98 : 0.66) : 0.02 + noise(minute, 4) * 0.02 + busy * 0.6) * 0.25e9));
  if (name === "WorkingSetBytes") return value(Math.round((busy === 1 ? (resource === "web" ? 0.61 : 0.49) : (resource === "web" ? 0.42 : 0.37) + noise(minute, 5) * 0.01 + busy * 0.18) * 0.5 * 1024 ** 3));
  if (name === "cpu_percent") return value(busy === 1 ? 40 : 6 + noise(minute, 6) * 3 + busy * 31);
  if (name === "memory_percent") return value(busy === 1 ? 51 : 47 + noise(minute, 7) + busy * 4);
  if (name === "cpu_credits_remaining") return ago < 8 ? {} : value(busy === 1 ? 287 : 300 - (sinceBusy > 0 ? 12 : 0));
  return undefined;
}

/** The saved answers: for each resource, number and part, the minutes by their time. */
let saved;
function load() {
  if (saved !== undefined) return saved;
  if (!existsSync(`${SAVED}/window.json`)) return (saved = null);
  const read = (file) => JSON.parse(readFileSync(`${SAVED}/${file}`, "utf8")).value;
  const numbers = new Map();
  const keep = (resource, files) => {
    for (const number of files.flatMap(read)) {
      for (const series of number.timeseries) {
        const minutes = new Map(series.data.map(({ timeStamp, ...point }) => [Date.parse(timeStamp), point]));
        numbers.set(`${resource}/${number.name.value}/${series.metadatavalues?.[0]?.value ?? ""}`, minutes);
      }
    }
  };
  keep("web", ["web-requests.json", "web-other.json"]);
  keep("api", ["api-requests.json", "api-other.json"]);
  keep("database", ["database.json"]);
  return (saved = { numbers, end: Date.parse(JSON.parse(readFileSync(`${SAVED}/window.json`, "utf8")).to) });
}
function replayed(resource, name, part, time, now) {
  const { numbers, end } = load();
  const then = time - (now - end);
  if (name === "Requests" && !part) {
    const parts = PARTS.map((each) => numbers.get(`${resource}/Requests/${each}`)?.get(then)?.total ?? 0);
    const total = parts.reduce((a, b) => a + b, 0);
    return { total, average: total, maximum: total, minimum: total };
  }
  const minutes = numbers.get(`${resource}/${name}/${part ?? ""}`);
  if (!minutes) return name in UNITS && !part ? {} : undefined;
  return minutes.get(then) ?? (name === "Requests" ? { total: 0 } : {});
}

/** One stretch of a number: what Azure would make of its minutes. */
function together(points, kinds) {
  const have = (kind) => points.map((point) => point[kind]).filter((value) => value !== undefined);
  const out = {};
  for (const kind of kinds) {
    const values = have(kind);
    if (values.length === 0) continue;
    out[kind] = kind === "total" ? values.reduce((a, b) => a + b, 0) : kind === "maximum" ? Math.max(...values) : kind === "minimum" ? Math.min(...values) : values.reduce((a, b) => a + b, 0) / values.length;
  }
  return out;
}

/** Answers a question to /azure/<web|api|database>/providers/Microsoft.Insights/metrics, or says that it isn't one. */
export function azure(url, now = Math.floor(Date.now() / MINUTE) * MINUTE) {
  const asked = url.pathname.match(/^\/azure\/(web|api|database)\/providers\/Microsoft\.Insights\/metrics$/);
  if (!asked) return undefined;
  const refuse = (message) => ({ status: 400, body: { code: "BadRequest", message } });
  const [resource, query] = [asked[1], url.searchParams];
  const length = STRETCHES[query.get("interval")];
  const [from, to] = (query.get("timespan") ?? "").split("/").map((moment) => Date.parse(moment));
  // Only the four kinds Azure knows, by their own names: never a word from the address as a property's name.
  const wanted = (query.get("aggregation") ?? "average").split(",");
  const kinds = KINDS.filter((kind) => wanted.includes(kind));
  const part = query.get("$filter")?.match(/^statusCodeCategory eq '(\*|\dxx)'$/)?.[1];
  if (!length || !(from < to) || (query.get("$filter") && !part)) return refuse("The question can't be read.");
  if (to < now - 93 * DAY) return refuse(`Query endTime: ${stamp(to)} is out of the Max metrics retention period: 93.00:00:00`);
  // Azure answers about its last 31 days of a longer range, and doesn't say that it left the rest out.
  const start = Math.max(from, to - 31 * DAY);
  const minuteOf = load() ? replayed : madeUp;

  const value = [];
  for (const name of query.get("metricnames").split(",")) {
    if (!(name in UNITS)) return refuse(`Failed to find metric configuration for provider, metric: ${name}`);
    const timeseries = [];
    for (const each of part === "*" ? PARTS : [part ?? null]) {
      if (each && name !== "Requests" && name !== "ResponseTime") return refuse(`Metric: ${name} does not support requested dimension combination: statuscodecategory`);
      const data = [];
      let any = false;
      for (let time = start; time < to; time += length * MINUTE) {
        const points = [];
        for (let minute = time; minute < Math.min(to, time + length * MINUTE); minute += MINUTE) {
          const point = minuteOf(resource, name, each, minute, now);
          any ||= point !== undefined && (!each || point.total > 0);
          points.push(point ?? {});
        }
        data.push({ timeStamp: stamp(time), ...together(points, kinds) });
      }
      // A part that never happened has no series at all.
      if (any) timeseries.push({ metadatavalues: each ? [{ name: { value: "statuscodecategory", localizedValue: "statuscodecategory" }, value: each }] : [], data });
    }
    value.push({ id: `/${resource}/providers/Microsoft.Insights/metrics/${name}`, type: "Microsoft.Insights/metrics", name: { value: name, localizedValue: name }, unit: UNITS[name], timeseries, errorCode: "Success" });
  }
  const body = { cost: Math.round((to - start) / MINUTE), timespan: `${stamp(start)}/${stamp(to)}`, interval: query.get("interval"), value, namespace: "made-up", resourceregion: "made-up" };
  const size = JSON.stringify(body).length;
  return size > 8_000_000 ? refuse(`The response size of ${size} exceeded maximum limit of 8MB. Please consider reducing the requested timespan duration.`) : { status: 200, body };
}

import { expect, test } from "vitest";
import { projectSubject, SUBJECTS } from "./project-icon";

test("a project's name decides its picture", () => {
  const byName = {
    "sqlserver-tuning-lab": "tuning",
    "ai-assisted-refactor-log": "assistant",
    "observability-drill": "signal",
    "design-decisions": "decisions",
    "oidc-protected-api": "key",
    "two-services-bookings": "services",
    "rabbitmq-reliable-consumer": "queue",
    "ef-core-sqlserver-patterns": "mapping",
    "dotnet-testing-strategy": "tests",
    "helpdesk-api": "tickets",
    "dotnet-ci-cd-pipeline": "pipeline",
    "dotnet-container-k8s-lab": "container",
    "azure-container-app-baseline": "cloud",
    "neetcode-250-csharp": "problems",
    "leetcode-tracker": "tracker",
    "orders-api": "code",
    "postgres-notes": "database",
  };
  expect(Object.fromEntries(Object.keys(byName).map((name) => [name, projectSubject({ name })]))).toEqual(byName);
});

test("what a description merely mentions doesn't outvote the name", () => {
  const description = "Four ADRs on real-time services: SQL Server bulk insert, rewrite vs refactor, tests in Docker on Azure";
  expect(projectSubject({ name: "design-decisions", description })).toBe("decisions");
});

test("the description and the topics decide when the name says nothing", () => {
  expect(projectSubject({ name: "nightjar", description: "Source code for a small website. Next.js and PostgreSQL." })).toBe("site");
  expect(projectSubject({ name: "nightjar", description: null, topics: ["kafka"] })).toBe("queue");
});

test("this site's own repository carries the Arkos mark, whatever its description says", () => {
  expect(projectSubject({ name: "arkos", description: "Source code for arkos.am, the Arkos website. Next.js and PostgreSQL." })).toBe("mark");
  expect(projectSubject({ name: "Arkos" })).toBe("mark");
  expect(projectSubject({ name: "arkos-notes" })).toBeUndefined();
});

test("a project that fits no subject gets none, so its first letter is shown", () => {
  expect(projectSubject({ name: "nightjar", description: "Notes from a long walk" })).toBeUndefined();
  expect(projectSubject({ name: "nightjar" })).toBeUndefined();
});

test("everyday words in a description pick no drawing", () => {
  const descriptions = [
    "Best practices by the author of the guide",
    "A high-performance parser with a benchmark",
    "Common problems and their fixes",
    "A clean architecture sample for consumers of the feed",
    "Statistics homework, with a few tests",
    "The identity and security pages of a brand",
    "A teaching assistant's notes on real-time services",
  ];
  expect(descriptions.filter((description) => projectSubject({ name: "nightjar", description }))).toEqual([]);
});

test("every subject can be reached", () => {
  const names = ["arkos", "ai-notes", "telemetry", "adr", "oauth-demo", "testing", "ci", "ticket-desk", "queue", "saga", "cloud", "docker-lab", "tuning", "orm", "portfolio", "puzzle", "dashboard", "redis", "sdk"];
  expect(names.map((name) => projectSubject({ name }))).toEqual([...SUBJECTS]);
});

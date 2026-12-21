// Answers like GitHub, LeetCode and Azure Monitor, with made-up work and numbers. The test copy of the site talks to this
// instead of to them.
import { createServer } from "node:http";
import { azure } from "./fake-azure.mjs";

const repository = (id, name, description, pushed) => ({
  id, name, description, html_url: `https://github.com/ani-example/${name}`, homepage: null, stargazers_count: id, forks_count: 0,
  fork: false, archived: false, private: false, pushed_at: pushed, topics: ["dotnet", "postgresql"],
});
const REPOSITORIES = [
  repository(1, "ledger", "A payment ledger that can be checked line by line", "2026-05-01T10:00:00Z"),
  repository(2, "route-planner", "Plans same-day deliveries", "2026-04-01T10:00:00Z"),
  repository(3, "notes", "Scribbles", "2026-03-01T10:00:00Z"),
];
const LANGUAGES = { ledger: { "C#": 9000, PowerShell: 1000 }, "route-planner": { TypeScript: 100 } };

const LEVELS = ["Easy", "Medium", "Hard"];
const PROBLEMS = [["two-sum", 1, "Two Sum", "Easy"], ["lru-cache", 146, "LRU Cache", "Medium"], ["trapping-rain-water", 42, "Trapping Rain Water", "Hard"]].map(([slug, number, title, difficulty], i) => ({
  slug, number, title, difficulty,
  submissions: [
    { id: String(1000 * i + 2), titleSlug: slug, statusDisplay: "Accepted", lang: "csharp", langName: "C#", runtime: "71 ms", memory: "44 MB", timestamp: String(1_790_000_000 - i * 90_000) },
    { id: String(1000 * i + 1), titleSlug: slug, statusDisplay: "Wrong Answer", lang: "csharp", langName: "C#", runtime: "N/A", memory: "N/A", timestamp: String(1_789_999_000 - i * 90_000) },
  ],
}));
const SESSION = "made-up-session-for-browser-tests";
const counts = (list) => [{ difficulty: "All", count: list.reduce((a, b) => a + b) }, ...LEVELS.map((difficulty, i) => ({ difficulty, count: list[i] }))];

function leetCode({ query, variables }, signedIn) {
  if (query.includes("matchedUser")) return { allQuestionsCount: counts([980, 2162, 1001]), matchedUser: { submitStatsGlobal: { acSubmissionNum: counts([1, 1, 1]) } } };
  if (query.includes("recentAcSubmissionList")) return { recentAcSubmissionList: PROBLEMS.slice(0, 2).map(({ submissions }) => submissions[0]) };
  if (query.includes("userStatus")) return { userStatus: { isSignedIn: signedIn, username: signedIn ? "ani-example" : "" } };
  if (query.includes("userProgressQuestionList")) {
    const questions = PROBLEMS.slice(variables.filters.skip).map((p) => ({ frontendId: String(p.number), title: p.title, titleSlug: p.slug, difficulty: p.difficulty.toUpperCase(), lastSubmittedAt: new Date(p.submissions[0].timestamp * 1000).toISOString() }));
    return { userProgressQuestionList: signedIn ? { totalNum: PROBLEMS.length, questions } : null };
  }
  if (query.includes("questionSubmissionList")) return { questionSubmissionList: { hasNext: false, submissions: signedIn ? PROBLEMS.find((p) => p.slug === variables.slug).submissions : null } };
  return Object.fromEntries(Object.entries(variables).map(([name, slug]) => {
    const p = PROBLEMS.find((candidate) => candidate.slug === slug);
    return [`q${name.slice(1)}`, { questionFrontendId: String(p.number), title: p.title, titleSlug: slug, difficulty: p.difficulty }];
  }));
}

createServer(async (request, response) => {
  const path = new URL(request.url, "http://fake").pathname;
  const send = (body, status = 200) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  if (path === "/graphql") {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    return send({ data: leetCode(JSON.parse(Buffer.concat(chunks)), (request.headers.cookie ?? "").includes(`LEETCODE_SESSION=${SESSION};`)) });
  }
  const numbers = azure(new URL(request.url, "http://fake"));
  if (numbers) return send(numbers.body, numbers.status);
  if (path === "/users/ani-example/repos") return send(REPOSITORIES);
  const language = path.match(/^\/repos\/ani-example\/([\w-]+)\/languages$/);
  return language ? send(LANGUAGES[language[1]] ?? {}) : send({ message: "Not Found" }, 404);
}).listen(8080);

/** What a project is about, as far as its picture goes. Each one but the mark has a drawing in components/tracked/project-icons.tsx. */
export const SUBJECTS = [
  "mark", "assistant", "signal", "decisions", "key", "tests", "pipeline", "tickets", "queue", "services", "cloud", "container",
  "tuning", "mapping", "site", "problems", "tracker", "database", "code",
] as const;
export type Subject = (typeof SUBJECTS)[number];

/**
 * The first rule that fits wins, so the narrower subjects come before the broad ones at the end. Each rule only has
 * words that name its subject: everyday ones such as "author", "practices", "performance" or "architecture" turn up in
 * descriptions of anything, and a wrong drawing is worse than the project's first letter.
 */
const RULES: [Subject, RegExp][] = [
  ["assistant", /\bai\b|\bllms?\b|\bgpt\b|copilot/],
  ["signal", /observab|telemetry|monitoring|\btracing\b|\bmetrics\b/],
  ["decisions", /\bdecisions?\b|\badrs?\b/],
  ["key", /\boidc\b|\boauth2?\b|\bauth\b|authenticat|authoriz|\bjwt\b|\bsso\b/],
  ["tests", /\btesting\b|test (pyramid|strategy|suite)|unit tests|xunit/],
  ["pipeline", /\bci\b|\bcd\b|pipeline|github actions/],
  ["tickets", /helpdesk|ticket/],
  ["queue", /rabbitmq|kafka|\bqueues?\b|message (broker|bus)|messaging/],
  ["services", /two.services|microservices?|\bsaga\b|distributed/],
  ["cloud", /azure|\baws\b|\bgcp\b|\bcloud\b|terraform/],
  ["container", /containers?\b|docker|kubernetes|\bk8s\b/],
  ["tuning", /tuning|slow.quer|query plan/],
  ["mapping", /\bef\b|entity framework|\borm\b|dapper/],
  ["site", /web ?site|next\.js|\bfrontend\b|portfolio/],
  ["problems", /neetcode|(practice|coding) problems|exercises|\bpuzzles?\b|\bkatas?\b/],
  ["tracker", /tracker|dashboard/],
  ["database", /sql|postgres|mongo|redis|\bdatabases?\b/],
  ["code", /\bapi\b|\blibrary\b|\bsdk\b|\bcli\b/],
];

/** This site's own repository. Its picture is the Arkos mark, the A of the site's icon. */
const OWN = "arkos";

const subjectIn = (text: string) => RULES.find(([, words]) => words.test(text.toLowerCase()))?.[0];

/**
 * Picks the drawing for a project. Its name decides first, because that is where its owner says what it is. The
 * description and topics only decide when the name says nothing, since they also list what was merely used.
 */
export function projectSubject({ name, description, topics = [] }: { name: string; description?: string | null; topics?: string[] }): Subject | undefined {
  if (name.toLowerCase() === OWN) return "mark";
  return subjectIn(name) ?? subjectIn([description ?? "", ...topics].join(" "));
}

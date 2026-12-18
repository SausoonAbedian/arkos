/** What a project is about, as far as its picture goes. Each one but the mark has a drawing in components/tracked/project-icons.tsx. */
export const SUBJECTS = [
  "mark", "assistant", "signal", "decisions", "key", "tests", "pipeline", "tickets", "queue", "services", "cloud", "container",
  "tuning", "mapping", "site", "problems", "tracker", "database", "code",
] as const;
export type Subject = (typeof SUBJECTS)[number];

/** The first rule that fits wins, so the narrower subjects come before the broad ones at the end. */
const RULES: [Subject, RegExp][] = [
  ["assistant", /\bai\b|\bllm\b|\bgpt\b|assistant|copilot/],
  ["signal", /observab|telemetry|monitor|tracing|metrics/],
  ["decisions", /decision|\badrs?\b|architecture/],
  ["key", /\boidc\b|\boauth|\bauth|\bjwt\b|identity|security/],
  ["tests", /\btest(s|ing)?\b|xunit|mutation/],
  ["pipeline", /\bci\b|\bcd\b|pipeline|github actions/],
  ["tickets", /helpdesk|ticket/],
  ["queue", /rabbitmq|kafka|queue|consumer|messaging/],
  ["services", /services\b|saga|distributed/],
  ["cloud", /azure|\baws\b|\bgcp\b|cloud|terraform/],
  ["container", /container|docker|kubernetes|\bk8s\b/],
  ["tuning", /tuning|slow.quer|performance|benchmark/],
  ["mapping", /\bef\b|entity framework|\borm\b|dapper/],
  ["site", /web ?site|next\.js|frontend|portfolio/],
  ["problems", /neetcode|practice|problems|exercises|puzzle/],
  ["tracker", /tracker|dashboard|statistics/],
  ["database", /sql|database|postgres|mongo|redis/],
  ["code", /\bapi\b|library|\bsdk\b|\bcli\b/],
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

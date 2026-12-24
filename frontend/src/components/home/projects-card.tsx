import Link from "next/link";
import { ProjectCircuit } from "@/components/tracked/project-circuit";
import { en } from "@/content/en";
import { languageShares, type ProjectsPage } from "@/lib/tracked";
import { Card, CardTop } from "./card";

const MOST = 3;

/** The first few projects, in the order the API's settings give them. The page has all of them, and more about each. */
export function ProjectsCard({ page }: { page: ProjectsPage }) {
  const projects = page.projects.slice(0, MOST);
  // One project alone would get a picture as wide as the card. It keeps the shape it has on the Projects page instead,
  // as large as there, or as the window's height allows, and sits in the middle with its words under it.
  const alone = projects.length === 1;
  return (
    <Card id="projects">
      <CardTop title={en.projects.title} href="/projects" more={en.projects.all} />
      <ul className="mt-10 grid gap-10 cards:mt-[clamp(1rem,4svh,3rem)] md:auto-cols-fr md:grid-flow-col md:gap-8">
        {projects.map((project) => (
          <li key={project.id} className={`rise-on-scroll min-w-0 ${alone ? "md:mx-auto md:w-full md:max-w-[26rem] md:text-center" : ""}`}>
            <Link href={`/projects#${project.name}`} className="group block">
              <div
                data-circuits-start
                className={`cut-corners h-44 bg-board ${alone ? "md:mx-auto md:aspect-[8/5] md:max-w-full cards:h-[clamp(8rem,100svh-33rem,16.25rem)]" : "cards:h-[clamp(8rem,100svh-33rem,19rem)]"}`}
              >
                <ProjectCircuit project={project} fill />
              </div>
              <h3 className="mt-4 text-2xl font-medium break-words transition-colors group-hover:text-amber">{project.name}</h3>
              {project.description && <p className="mt-2 line-clamp-3 leading-relaxed text-ash">{project.description}</p>}
              <p className="mt-2 text-sm text-ivory/85">
                {languageShares(project.languages).slice(0, 3).map(({ name }) => name).join(" · ")}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

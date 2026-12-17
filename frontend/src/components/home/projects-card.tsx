import Link from "next/link";
import { ProjectCircuit } from "@/components/tracked/project-circuit";
import { en } from "@/content/en";
import { languageShares, type ProjectsPage } from "@/lib/tracked";
import { Card, CardTop } from "./card";

const MOST = 3;

/** The first few projects, in the order chosen in Admin. The page has all of them, and more about each. */
export function ProjectsCard({ page }: { page: ProjectsPage }) {
  const projects = page.projects.slice(0, MOST);
  return (
    <Card id="projects">
      <CardTop title={en.projects.title} href="/projects" more={en.projects.all} />
      <ul className="mt-10 grid gap-10 cards:mt-[clamp(1rem,4svh,3rem)] md:auto-cols-fr md:grid-flow-col md:gap-8">
        {projects.map((project) => (
          <li key={project.id} className="rise-on-scroll min-w-0">
            <Link href={`/projects#${project.name}`} className="group block">
              <div data-circuits-start className="cut-corners h-44 bg-board cards:h-[clamp(8rem,100svh-33rem,19rem)]">
                <ProjectCircuit name={project.name} fill />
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

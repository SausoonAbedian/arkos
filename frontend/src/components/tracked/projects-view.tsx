import { Arrive } from "@/components/site/arrive";
import { en } from "@/content/en";
import { readableAddress } from "@/lib/content";
import { languageShares, type Project, type ProjectsPage } from "@/lib/tracked";
import { LocalTime } from "./local-time";
import { PageTraces } from "./page-traces";
import { ProjectCircuit } from "./project-circuit";
import { Updated } from "./updated";

const { projects } = en;

export function ProjectsView({ page }: { page: ProjectsPage }) {
  return (
    <main id="content" className="relative flex-1 overflow-x-clip pb-28">
      <PageTraces />
      <header className="relative mx-auto max-w-6xl px-5 pt-20 pb-12 sm:px-8 sm:pt-28">
        <h1 className="text-5xl leading-none font-medium sm:text-7xl">{projects.title}</h1>
        <p className="mt-6 max-w-xl text-lg text-ivory/85">
          {projects.intro}{" "}
          <a href={`https://github.com/${page.user}`} rel="me noopener" className="text-amber underline decoration-gold/50 underline-offset-4 hover:decoration-amber">
            {projects.profile}
          </a>
        </p>
        <div className="mt-4">
          <Updated at={page.updatedAt} intervalMinutes={page.intervalMinutes} />
        </div>
      </header>
      <ul className="relative mx-auto max-w-6xl px-5 sm:px-8">
        {page.projects.map((project) => (
          <li key={project.id} id={project.name} className="group scroll-mt-16 rise-on-scroll grid items-center gap-x-14 gap-y-6 border-t border-gold/25 py-12 lg:grid-cols-[26rem_1fr]">
            <div className="cut-corners bg-board [--cut:22px]">
              <ProjectCircuit project={project} />
            </div>
            <ProjectDetails project={project} />
          </li>
        ))}
      </ul>
      <Arrive />
    </main>
  );
}

function ProjectDetails({ project }: { project: Project }) {
  const languages = languageShares(project.languages);
  return (
    <div className="min-w-0">
      <h2 className="text-3xl leading-tight font-medium break-words sm:text-4xl">
        <a href={project.address} rel="noopener" className="transition-colors hover:text-amber">
          {project.name}
        </a>
      </h2>
      {project.description && <p className="mt-4 max-w-2xl text-lg leading-relaxed text-ivory/85">{project.description}</p>}
      {languages.length > 0 && (
        <ul aria-label={projects.languages} className="mt-5 flex flex-wrap gap-x-5 gap-y-1">
          {languages.map(({ name, percent }) => (
            <li key={name}>
              {name} <span className="text-ash">{percent}%</span>
            </li>
          ))}
        </ul>
      )}
      {project.topics.length > 0 && (
        <ul aria-label={projects.topics} className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ash">
          {project.topics.map((topic) => (
            <li key={topic}>{topic}</li>
          ))}
        </ul>
      )}
      <p className="mt-5 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ash">
        <span>
          {projects.lastChange} <LocalTime at={project.pushedAt} />
        </span>
        {project.stars > 0 && <span>{projects.stars(project.stars)}</span>}
        {project.forks > 0 && <span>{projects.forks(project.forks)}</span>}
        {project.isArchived && <span>{projects.archived}</span>}
      </p>
      <p className="mt-5 flex flex-wrap gap-x-7 gap-y-2">
        {/* Read out with the project's name, so a list of links makes sense on its own. */}
        <a href={project.address} rel="noopener" aria-label={`${projects.code}: ${project.name}`} className="text-amber underline decoration-gold/50 underline-offset-4 hover:decoration-amber">
          {projects.code}
        </a>
        {project.homepage && (
          <a href={project.homepage} rel="noopener" className="break-all text-amber underline decoration-gold/50 underline-offset-4 hover:decoration-amber">
            {readableAddress(project.homepage)}
          </a>
        )}
      </p>
    </div>
  );
}

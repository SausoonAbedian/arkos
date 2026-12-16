import { getText } from "@/content/server-text";
import type { Text } from "@/content/text";
import { readableAddress } from "@/lib/content";
import { languageShares, type Project, type ProjectsPage } from "@/lib/tracked";
import { LocalTime } from "./local-time";
import { ProjectCircuit } from "./project-circuit";
import { Updated } from "./updated";

export async function ProjectsView({ page }: { page: ProjectsPage }) {
  const text = await getText();
  const { t } = text;
  return (
    <main id="content" className="flex-1 pb-28">
      <header className="mx-auto max-w-6xl px-5 pt-20 pb-12 sm:px-8 sm:pt-28">
        <h1 className="text-5xl leading-none font-medium sm:text-7xl">{t("page.projects")}</h1>
        <p className="mt-6 max-w-xl text-lg text-ivory/85">
          {t("projects.intro")}{" "}
          <a href={`https://github.com/${page.user}`} rel="me noopener" className="text-amber underline decoration-gold/50 underline-offset-4 hover:decoration-amber">
            {t("projects.profile")}
          </a>
        </p>
        <div className="mt-4">
          <Updated text={text} at={page.updatedAt} intervalMinutes={page.intervalMinutes} />
        </div>
      </header>
      <ul className="mx-auto max-w-6xl px-5 sm:px-8">
        {page.projects.map((project) => (
          <li key={project.id} className="group rise-on-scroll grid items-center gap-x-14 gap-y-6 border-t border-gold/25 py-12 lg:grid-cols-[26rem_1fr]">
            <div className="cut-corners bg-board [--cut:22px]">
              <ProjectCircuit name={project.name} />
            </div>
            <ProjectDetails text={text} project={project} />
          </li>
        ))}
      </ul>
    </main>
  );
}

function ProjectDetails({ text, project }: { text: Text; project: Project }) {
  const { t, plural } = text;
  const [before, after] = text.around("projects.changed", "when");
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
        <ul aria-label={t("projects.languages")} className="mt-5 flex flex-wrap gap-x-5 gap-y-1">
          {languages.map(({ name, percent }) => (
            <li key={name}>
              {name} <span className="text-ash">{percent}%</span>
            </li>
          ))}
        </ul>
      )}
      {project.topics.length > 0 && (
        <ul aria-label={t("projects.topics")} className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ash">
          {project.topics.map((topic) => (
            <li key={topic}>{topic}</li>
          ))}
        </ul>
      )}
      <p className="mt-5 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ash">
        <span>
          {before}
          <LocalTime at={project.pushedAt} />
          {after}
        </span>
        {project.stars > 0 && <span>{plural("projects.stars", project.stars)}</span>}
        {project.forks > 0 && <span>{plural("projects.forks", project.forks)}</span>}
        {project.isArchived && <span>{t("projects.archived")}</span>}
      </p>
      <p className="mt-5 flex flex-wrap gap-x-7 gap-y-2">
        {/* Read out with the project's name, so a list of links makes sense on its own. */}
        <a href={project.address} rel="noopener" aria-label={`${t("projects.code")}: ${project.name}`} className="text-amber underline decoration-gold/50 underline-offset-4 hover:decoration-amber">
          {t("projects.code")}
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

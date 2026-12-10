import Link from "next/link";
import { loadWorkspace } from "@/server/caller";

export default async function ProjectListPage() {
  const loaded = await loadWorkspace();
  if (!loaded.mirrored || !loaded.workspace) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-16">
        <h1 className="text-4xl font-semibold">Workspace</h1>
        <p className="text-muted mt-4 max-w-xl text-base leading-relaxed">
          Signed in. Membership has not been mirrored yet.
        </p>
      </main>
    );
  }

  const projects = await loaded.caller.projects.list();

  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-primary text-sm tracking-[0.18em] uppercase">Projects</p>
          <h1 className="mt-3 text-4xl font-semibold">{loaded.workspace.name}</h1>
        </div>
        {loaded.workspace.canCreateProject ? (
          <Link
            href="/app/projects/new"
            className="bg-primary text-primary-foreground hover:bg-primary-hover inline-flex min-h-12 items-center rounded-md px-4 text-sm font-medium"
          >
            New project
          </Link>
        ) : (
          <p className="text-muted max-w-xs text-sm">
            Your role can open projects. Creating them needs an estimator, administrator, or owner.
          </p>
        )}
      </div>
      {projects.length === 0 ? (
        <p className="text-muted mt-10 text-base">No projects yet.</p>
      ) : (
        <ul className="mt-10 grid gap-3">
          {projects.map((project) => (
            <li key={project.id}>
              <Link
                href={`/app/projects/${project.id}`}
                className="border-border hover:bg-surface block rounded-md border px-4 py-4"
              >
                <span className="block text-base font-medium">{project.name}</span>
                <span className="text-muted mt-1 block text-sm">
                  {project.customerName} · {project.propertyName}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

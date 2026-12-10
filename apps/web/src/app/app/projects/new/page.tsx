import Link from "next/link";
import { ProjectCreateForm } from "@/components/workspace/project-create-form";
import { loadWorkspace } from "@/server/caller";

export default async function NewProjectPage() {
  const loaded = await loadWorkspace();
  if (!loaded.mirrored || !loaded.workspace) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-16">
        <p className="text-muted">Signed in. Membership has not been mirrored yet.</p>
      </main>
    );
  }
  if (!loaded.workspace.canCreateProject) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-16">
        <h1 className="text-4xl font-semibold">New project</h1>
        <p className="text-muted mt-4">Your role cannot create projects.</p>
        <Link href="/app" className="text-primary mt-6 inline-flex min-h-12 items-center text-sm">
          Back to projects
        </Link>
      </main>
    );
  }

  const customers = await loaded.caller.customers.list();

  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <p className="text-primary text-sm tracking-[0.18em] uppercase">Projects</p>
      <h1 className="mt-3 text-4xl font-semibold">New project</h1>
      <p className="text-muted mt-4 max-w-xl text-base leading-relaxed">
        A project belongs to one customer and one property. Areas can nest, such as a floor and a
        room inside it.
      </p>
      <div className="mt-10">
        <ProjectCreateForm customers={customers} />
      </div>
    </main>
  );
}

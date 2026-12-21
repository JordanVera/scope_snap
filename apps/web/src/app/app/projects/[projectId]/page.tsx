import Link from "next/link";
import { notFound } from "next/navigation";
import { TRPCError } from "@trpc/server";
import { ProjectEditor } from "@/components/workspace/project-editor";
import { WalkthroughGallery } from "@/components/workspace/walkthrough-gallery";
import { loadWorkspace } from "@/server/caller";

export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const loaded = await loadWorkspace();
  if (!loaded.mirrored || !loaded.workspace) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-16">
        <p className="text-muted">Signed in. Membership has not been mirrored yet.</p>
      </main>
    );
  }

  try {
    const [project, members, gallery] = await Promise.all([
      loaded.caller.projects.get({ id: projectId }),
      loaded.caller.workspace.members(),
      loaded.caller.walkthroughs.forProject({ id: projectId }),
    ]);

    return (
      <main className="mx-auto max-w-3xl px-6 py-16">
        <Link href="/app" className="text-primary inline-flex min-h-12 items-center text-sm">
          Projects
        </Link>
        <p className="text-primary mt-4 text-sm tracking-[0.18em] uppercase">Project</p>
        <h1 className="mt-3 text-4xl font-semibold">{project.name}</h1>
        <p className="text-muted mt-4 text-base">
          {project.customer.displayName} · {project.property.name}
        </p>
        <p className="text-muted mt-1 text-sm">
          {project.property.line1}, {project.property.city}, {project.property.region}{" "}
          {project.property.postalCode}
        </p>
        <Link href={`/app/projects/${projectId}/estimate`} className="text-primary mt-6 inline-flex min-h-12 items-center text-sm">
          Estimate
        </Link>
        <WalkthroughGallery gallery={gallery} projectId={projectId} />
        <div className="mt-10">
          <ProjectEditor
            project={project}
            members={members}
            canEdit={loaded.workspace.canCreateProject}
          />
        </div>
      </main>
    );
  } catch (error) {
    if (error instanceof TRPCError && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }
}

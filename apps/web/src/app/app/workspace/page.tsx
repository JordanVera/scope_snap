import { AiSettingsForm } from "@/components/workspace/ai-settings-form";
import { OrganizationProfilePanel } from "@/components/workspace/organization-profile-panel";
import { SettingsForm } from "@/components/workspace/settings-form";
import { loadWorkspace } from "@/server/caller";

export default async function WorkspacePage() {
  const loaded = await loadWorkspace();
  if (!loaded.mirrored || !loaded.workspace) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-16">
        <h1 className="text-4xl font-semibold">Workspace</h1>
        <p className="text-muted mt-4">Signed in. Membership has not been mirrored yet.</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <p className="text-primary text-sm tracking-[0.18em] uppercase">Workspace</p>
      <h1 className="mt-3 text-4xl font-semibold">{loaded.workspace.name}</h1>
      <p className="text-muted mt-4 text-sm">Role {loaded.workspace.role}</p>
      <p className="text-muted mt-4 max-w-xl text-sm leading-relaxed">
        The company name, invites, and roles are managed in Clerk. Currency and proposal text are
        stored here.
      </p>
      <div className="mt-10">
        <SettingsForm workspace={loaded.workspace} />
        <AiSettingsForm settings={await loaded.caller.aiSettings.current()} />
      </div>
      <div className="mt-12">
        <OrganizationProfilePanel />
      </div>
    </main>
  );
}

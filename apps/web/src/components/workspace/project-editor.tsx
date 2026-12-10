"use client";

import type { Member, ProjectDetail } from "@scopesnap/validators";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorMessage, webApi } from "@/lib/api";

export function ProjectEditor({
  project,
  members,
  canEdit,
}: {
  project: ProjectDetail;
  members: Member[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState(project.name);
  const [areaName, setAreaName] = useState("");
  const [parentAreaId, setParentAreaId] = useState("");
  const [membershipId, setMembershipId] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const assigned = new Set(project.assignments.map((assignment) => assignment.membershipId));
  const available = members.filter((member) => !assigned.has(member.membershipId));

  async function run(action: () => Promise<unknown>) {
    setPending(true);
    setMessage(null);
    try {
      await action();
      router.refresh();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-10">
      <section className="grid gap-3">
        <h2 className="text-xl font-semibold">Areas</h2>
        {project.property.areas.length === 0 ? (
          <p className="text-muted text-sm">No areas yet.</p>
        ) : (
          <ul className="grid gap-2">
            {project.property.areas.map((area) => {
              const parent = project.property.areas.find((item) => item.id === area.parentAreaId);
              return (
                <li key={area.id} className="border-border rounded-md border px-4 py-3 text-sm">
                  {parent ? `${parent.name} / ${area.name}` : area.name}
                </li>
              );
            })}
          </ul>
        )}
        {canEdit && !project.archivedAt ? (
          <form
            className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                await webApi.areas.create.mutate({
                  propertyId: project.property.id,
                  name: areaName,
                  parentAreaId: parentAreaId || null,
                });
                setAreaName("");
              });
            }}
          >
            <input
              required
              value={areaName}
              onChange={(event) => setAreaName(event.target.value)}
              placeholder="Area name"
              className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
            />
            <select
              value={parentAreaId}
              onChange={(event) => setParentAreaId(event.target.value)}
              className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
            >
              <option value="">No parent</option>
              {project.property.areas.map((area) => (
                <option key={area.id} value={area.id}>
                  Inside {area.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={pending}
              className="border-border min-h-12 rounded-md border px-4 text-sm"
            >
              Add area
            </button>
          </form>
        ) : null}
      </section>

      <section className="grid gap-3">
        <h2 className="text-xl font-semibold">People</h2>
        {project.assignments.length === 0 ? (
          <p className="text-muted text-sm">Nobody is assigned yet. Anyone in the company can still open this project.</p>
        ) : (
          <ul className="grid gap-2">
            {project.assignments.map((assignment) => (
              <li key={assignment.id} className="border-border flex items-center justify-between gap-4 rounded-md border px-4 py-3 text-sm">
                <span>
                  {assignment.displayName ?? assignment.email}
                  <span className="text-muted"> · {assignment.role}</span>
                </span>
                {canEdit && !project.archivedAt ? (
                  <button
                    type="button"
                    disabled={pending}
                    className="text-primary min-h-12 px-2 text-sm"
                    onClick={() => {
                      void run(() => webApi.assignments.remove.mutate({ assignmentId: assignment.id }));
                    }}
                  >
                    Remove
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {canEdit && !project.archivedAt && available.length > 0 ? (
          <form
            className="flex flex-wrap gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                await webApi.assignments.add.mutate({
                  projectId: project.id,
                  membershipId,
                });
                setMembershipId("");
              });
            }}
          >
            <select
              required
              value={membershipId}
              onChange={(event) => setMembershipId(event.target.value)}
              className="border-border bg-surface text-foreground min-h-12 flex-1 rounded-md border px-3"
            >
              <option value="">Choose a person</option>
              {available.map((member) => (
                <option key={member.membershipId} value={member.membershipId}>
                  {member.displayName ?? member.email}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={pending}
              className="border-border min-h-12 rounded-md border px-4 text-sm"
            >
              Assign
            </button>
          </form>
        ) : null}
      </section>

      <section className="grid gap-3">
        <h2 className="text-xl font-semibold">Contacts</h2>
        {project.customer.contacts.length === 0 ? (
          <p className="text-muted text-sm">No contacts yet.</p>
        ) : (
          <ul className="grid gap-2 text-sm">
            {project.customer.contacts.map((contact) => (
              <li key={contact.id}>
                {contact.name}
                {contact.email ? <span className="text-muted"> · {contact.email}</span> : null}
              </li>
            ))}
          </ul>
        )}
        {canEdit && !project.archivedAt ? (
          <form
            className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                await webApi.customers.contacts.create.mutate({
                  customerId: project.customer.id,
                  name: contactName,
                  email: contactEmail,
                });
                setContactName("");
                setContactEmail("");
              });
            }}
          >
            <input
              required
              value={contactName}
              onChange={(event) => setContactName(event.target.value)}
              placeholder="Name"
              className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
            />
            <input
              type="email"
              value={contactEmail}
              onChange={(event) => setContactEmail(event.target.value)}
              placeholder="Email"
              className="border-border bg-surface text-foreground min-h-12 rounded-md border px-3"
            />
            <button type="submit" disabled={pending} className="border-border min-h-12 rounded-md border px-4 text-sm">
              Add contact
            </button>
          </form>
        ) : null}
      </section>

      {canEdit && !project.archivedAt ? (
        <section className="grid gap-3">
          <h2 className="text-xl font-semibold">Project</h2>
          <form
            className="flex flex-wrap gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => webApi.projects.update.mutate({ id: project.id, name }));
            }}
          >
            <input
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="border-border bg-surface text-foreground min-h-12 flex-1 rounded-md border px-3"
            />
            <button
              type="submit"
              disabled={pending}
              className="bg-primary text-primary-foreground hover:bg-primary-hover disabled:opacity-50 min-h-12 rounded-md px-4 text-sm font-medium"
            >
              Rename
            </button>
          </form>
          <button
            type="button"
            disabled={pending}
            className="border-border text-danger min-h-12 w-fit rounded-md border px-4 text-sm"
            onClick={() => {
              void run(async () => {
                await webApi.projects.archive.mutate({ id: project.id });
                router.push("/app");
              });
            }}
          >
            Archive project
          </button>
        </section>
      ) : null}
      {project.archivedAt ? <p className="text-muted text-sm">This project is archived.</p> : null}
      {message ? <p className="text-sm">{message}</p> : null}
    </div>
  );
}

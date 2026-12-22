import "./load-env";
import { buildEstimateDraft } from "@scopesnap/api";

export async function draftEstimate(input: {
  organizationId: string;
  projectId: string;
  actorUserId: string | null;
}) {
  await buildEstimateDraft(input);
}

import "../load-env";
import { purgeRetiredEvidence } from "@scopesnap/api";
import { schedules } from "@trigger.dev/sdk";

export const purgeEvidenceMedia = schedules.task({
  id: "media.purge-retired-evidence",
  cron: "*/5 * * * *",
  run: async () => {
    await purgeRetiredEvidence();
  },
});

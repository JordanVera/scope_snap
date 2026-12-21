import { ffmpeg } from "@trigger.dev/build/extensions/core";
import { defineConfig } from "@trigger.dev/sdk";

export default defineConfig({
  project: "proj_znkirsvwmzctybtuhyge",
  dirs: ["./src/trigger"],
  maxDuration: 3600,
  build: {
    extensions: [ffmpeg()],
  },
});

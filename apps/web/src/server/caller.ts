import "server-only";

import { appRouter, membershipNotMirroredMessage } from "@scopesnap/api";
import { TRPCError } from "@trpc/server";
import { createContext } from "@/server/context";

export async function loadWorkspace() {
  const caller = appRouter.createCaller(await createContext());
  try {
    const workspace = await caller.workspace.current();
    return { caller, workspace, mirrored: true as const };
  } catch (error) {
    if (
      error instanceof TRPCError &&
      error.code === "PRECONDITION_FAILED" &&
      error.message === membershipNotMirroredMessage
    ) {
      return { caller, workspace: null, mirrored: false as const };
    }
    throw error;
  }
}

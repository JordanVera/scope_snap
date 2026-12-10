"use client";

import type { AppRouter } from "@scopesnap/api";
import { createTRPCClient, httpBatchLink, TRPCClientError } from "@trpc/client";

export const webApi = createTRPCClient<AppRouter>({
  links: [
    httpBatchLink({
      url: "/api/trpc",
      fetch: (url, options) => fetch(url, { ...options, credentials: "include" }),
    }),
  ],
});

export function errorMessage(error: unknown) {
  if (error instanceof TRPCClientError) {
    return error.message;
  }
  return "The request failed.";
}

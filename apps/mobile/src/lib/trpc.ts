import type { AppRouter } from "@scopesnap/api";
import { createTRPCClient, httpBatchLink, TRPCClientError } from "@trpc/client";

const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3000";

export function createMobileClient(getToken: () => Promise<string | null>) {
  return createTRPCClient<AppRouter>({
    links: [
      httpBatchLink({
        url: `${apiUrl}/api/trpc`,
        headers: async () => {
          const token = await getToken();
          return token ? { Authorization: `Bearer ${token}` } : {};
        },
      }),
    ],
  });
}

export function errorMessage(error: unknown) {
  if (error instanceof TRPCClientError) {
    return error.message;
  }
  return "The request failed.";
}

export function isPrecondition(error: unknown) {
  return error instanceof TRPCClientError && error.data?.code === "PRECONDITION_FAILED";
}

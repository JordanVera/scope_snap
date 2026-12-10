import { useAuth } from "@clerk/expo";
import { useMemo } from "react";
import { createMobileClient } from "@/lib/trpc";

export function useCompanyClient() {
  const { getToken } = useAuth();
  return useMemo(() => createMobileClient(() => getToken({ skipCache: true })), [getToken]);
}

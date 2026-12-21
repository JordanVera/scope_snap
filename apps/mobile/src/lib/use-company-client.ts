import { useAuth, useClerk } from "@clerk/expo";
import { useCallback, useMemo } from "react";
import { createMobileClient } from "@/lib/trpc";

export function useCompanySession() {
  const { orgId, sessionId } = useAuth();
  const clerk = useClerk();
  const isCurrentCompany = useCallback(
    () =>
      Boolean(
        orgId &&
        sessionId &&
        clerk.session?.id === sessionId &&
        clerk.session.lastActiveOrganizationId === orgId &&
        (!clerk.organization || clerk.organization.id === orgId),
      ),
    [clerk, orgId, sessionId],
  );
  const getToken = useCallback(async () => {
    const session = clerk.session;
    if (!orgId || !session || !isCurrentCompany()) return null;
    const token = await session.getToken({ organizationId: orgId, skipCache: true });
    return isCurrentCompany() ? token : null;
  }, [clerk, isCurrentCompany, orgId]);
  const client = useMemo(() => createMobileClient(getToken), [getToken]);
  return { client, getToken, isCurrentCompany };
}

export function useCompanyClient() {
  return useCompanySession().client;
}

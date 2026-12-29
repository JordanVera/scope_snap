import {
  Banner,
  Button,
  EmptyState,
  LoadingState,
  ScopeSuggestionCard,
  SectionHeader,
} from "@scopesnap/ui-native";
import type { ScopeReview } from "@scopesnap/validators";
import { TRPCClientError } from "@trpc/client";
import { useLayoutEffect, useState } from "react";
import { View } from "react-native";
import type { createMobileClient } from "@/lib/trpc";
import { PricedReview } from "./priced-review";
import { canReadReviewEstimate } from "./review-presenter";

type Client = ReturnType<typeof createMobileClient>;
type Item = ScopeReview["sections"][number]["items"][number];
type ScopeRead =
  | { kind: "loading" }
  | { kind: "not_found" | "access" | "workspace" | "error" }
  | { kind: "ready"; review: ScopeReview };

type ScopeProps = {
  client: Client;
  walkthroughId: string;
  projectId: string;
  syncStatus: string | null;
  isCurrentCompany: () => boolean;
  onRefresh: () => void;
};

function scopeReadFailure(error: unknown): ScopeRead {
  const code = error instanceof TRPCClientError ? error.data?.code : undefined;
  if (code === "NOT_FOUND") return { kind: "not_found" };
  if (code === "FORBIDDEN" || code === "UNAUTHORIZED") return { kind: "access" };
  if (code === "PRECONDITION_FAILED") return { kind: "workspace" };
  return { kind: "error" };
}

function itemDetail(item: Item): string {
  const quantity =
    item.quantity === null
      ? "Quantity not confirmed"
      : `${item.quantity}${item.unit ? ` ${item.unit}` : ""}`;
  return [
    item.detail,
    quantity,
    item.evidenceRemoved ? "Cited evidence was removed." : null,
  ]
    .filter(Boolean)
    .join("\n");
}

function ScopeContents({
  review,
  client,
  projectId,
  isCurrentCompany,
  onRefresh,
}: {
  review: ScopeReview;
  client: Client;
  projectId: string;
  isCurrentCompany: () => boolean;
  onRefresh: () => void;
}) {
  const [showScope, setShowScope] = useState(false);
  const sample = review.mock;
  const sections = review.sections.filter((section) => section.items.length > 0);

  return (
    <>
      {sample ? (
        <Banner
          title="Sample estimate"
          tone="suggested"
          detail="These lines come from sample data, not a finished estimate."
        />
      ) : review.run?.mock ? (
        <Banner
          title="Latest run used sample data"
          tone="suggested"
          detail="Any existing scope is shown separately below."
        />
      ) : null}
      {!review.processingConfigured || !review.gatewayConfigured ? (
        <Banner
          title="Scope generation is not fully configured"
          tone="warning"
          detail={
            !review.processingConfigured
              ? "This workspace has no processing service configured. Any existing suggestions appear below."
              : "This workspace has no AI provider configured. Any existing suggestions appear below."
          }
        />
      ) : null}
      {review.run?.status === "pending" ? (
        <Banner
          title="Scope processing is pending"
          detail="Refresh to check for updates. Captured evidence is still on this page."
        />
      ) : review.run?.status === "failed" ? (
        <Banner
          title="Scope processing failed"
          tone="danger"
          detail="Saved capture is still available above. Any suggestions already saved are shown below."
        />
      ) : null}
      {!review.canEdit ? (
        <Banner
          title="Estimator review required"
          detail="You can review the evidence here. An estimator edits the draft estimate."
        />
      ) : null}
      {canReadReviewEstimate(review) ? (
        <PricedReview
          client={client}
          projectId={projectId}
          canEdit={review.canEdit}
          mock={review.mock || review.run?.mock === true}
          isCurrentCompany={isCurrentCompany}
        />
      ) : null}
      <Button
        label={showScope ? "Hide scope notes" : "Show scope notes"}
        variant="secondary"
        onPress={() => setShowScope((value) => !value)}
      />
      {showScope ? (
        sections.length === 0 ? (
          <EmptyState
            title="No scope notes yet"
            detail={
              review.run
                ? "No suggestions have been saved for this walkthrough."
                : "No scope run has been recorded for this walkthrough."
            }
          />
        ) : (
          sections.map((section) => (
            <View key={section.id} className="gap-2">
              <SectionHeader title={section.name} />
              {section.items.map((item) => (
                <ScopeSuggestionCard
                  key={item.id}
                  title={item.title}
                  detail={itemDetail(item)}
                  state="Included"
                  needsReview={item.requiresReview}
                />
              ))}
            </View>
          ))
        )
      ) : null}
      <Button label="Refresh estimate" variant="secondary" onPress={onRefresh} />
    </>
  );
}

/** This block is remounted for every focused, online review generation. */
export function ScopeApprovalList({
  client,
  walkthroughId,
  projectId,
  syncStatus,
  isCurrentCompany,
  onRefresh,
}: ScopeProps) {
  const [read, setRead] = useState<ScopeRead>({ kind: "loading" });

  useLayoutEffect(() => {
    const request = new AbortController();
    if (isCurrentCompany()) {
      void client.scope.review.query({ walkthroughId }, { signal: request.signal }).then(
        (review) => {
          if (!request.signal.aborted && isCurrentCompany()) {
            setRead(
              review.walkthroughId === walkthroughId && review.projectId === projectId
                ? { kind: "ready", review }
                : { kind: "error" },
            );
          }
        },
        (error: unknown) => {
          if (!request.signal.aborted && isCurrentCompany())
            setRead(scopeReadFailure(error));
        },
      );
    }
    return () => request.abort();
  }, [client, isCurrentCompany, projectId, walkthroughId]);

  if (read.kind === "loading") return <LoadingState label="Loading estimate" />;
  if (read.kind === "ready") {
    return (
      <ScopeContents
        review={read.review}
        client={client}
        projectId={projectId}
        isCurrentCompany={isCurrentCompany}
        onRefresh={onRefresh}
      />
    );
  }
  const pendingSync =
    syncStatus === "local_only" ||
    syncStatus === "pending" ||
    syncStatus === "synchronizing";
  const [title, detail]: readonly [string, string] =
    read.kind === "not_found"
      ? pendingSync
        ? [
            "Walkthrough waiting to sync",
            "Evidence stays on this phone. In Home, check sync, then return to refresh the estimate.",
          ]
        : [
            "Walkthrough not found on the server",
            "Your local capture is still available. Check the sync status in Home, then try again.",
          ]
      : read.kind === "access"
        ? [
            "Estimate access unavailable",
            "The server did not grant access to this walkthrough. Check your active company and sign-in.",
          ]
        : read.kind === "workspace"
          ? [
              "Company setup is incomplete",
              "The server could not confirm the active company. Check company setup in Settings.",
            ]
          : [
              "Estimate could not be loaded",
              "Check your connection and try again. Your local evidence is still available.",
            ];
  return (
    <Banner
      title={title}
      detail={detail}
      tone={read.kind === "error" ? "danger" : "warning"}
      action={<Button label="Refresh estimate" variant="secondary" onPress={onRefresh} />}
    />
  );
}

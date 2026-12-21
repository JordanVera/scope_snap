import {
  Banner,
  Button,
  Card,
  Chip,
  EmptyState,
  LoadingState,
  ScopeSuggestionCard,
  SectionHeader,
} from "@scopesnap/ui-native";
import type { ScopeReview } from "@scopesnap/validators";
import { TRPCClientError } from "@trpc/client";
import { useLayoutEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import type { createMobileClient } from "@/lib/trpc";
import { PricedReview } from "./priced-review";
import { canApproveReviewItem, canReadReviewEstimate } from "./review-presenter";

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

const itemState: Record<Item["reviewState"], string> = {
  SUGGESTED: "Suggested",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  EDITED: "Edited",
};

const stageState = {
  not_started: { label: "Not started", tone: "neutral" },
  pending: { label: "Pending", tone: "warning" },
  failed: { label: "Failed", tone: "danger" },
  succeeded: { label: "Complete", tone: "success" },
} as const;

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
  return [item.detail, quantity].filter(Boolean).join("\n");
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
  const [approving, setApproving] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const operation = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => operation.current?.abort(), []);

  async function approve(item: Item) {
    if (
      operation.current ||
      !canApproveReviewItem(review, item.reviewState) ||
      !isCurrentCompany()
    ) {
      return;
    }

    const request = new AbortController();
    operation.current = request;
    setApproving(item.id);
    setFailed(false);
    try {
      await client.scope.approveItem.mutate({ id: item.id }, { signal: request.signal });
      if (!request.signal.aborted && isCurrentCompany()) onRefresh();
    } catch (error) {
      if (!request.signal.aborted && isCurrentCompany()) {
        const failure = scopeReadFailure(error).kind;
        if (failure === "access" || failure === "workspace" || failure === "not_found") {
          onRefresh();
        } else {
          setFailed(true);
        }
      }
    } finally {
      operation.current = null;
      if (!request.signal.aborted && isCurrentCompany()) setApproving(null);
    }
  }

  const sample = review.mock;
  const sections = review.sections.filter((section) => section.items.length > 0);

  return (
    <>
      {sample ? (
        <Banner
          title="Sample scope"
          tone="suggested"
          detail="These are sample suggestions, not a finished estimate."
        />
      ) : review.run?.mock ? (
        <Banner
          title="Latest run used sample data"
          tone="suggested"
          detail="Any existing scope suggestions are shown separately below."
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
          detail="Refresh scope to check for updates. Captured evidence is still available above."
        />
      ) : review.run?.status === "failed" ? (
        <Banner
          title="Scope processing failed"
          tone="danger"
          detail="Saved capture is still available above. Any suggestions already saved are shown below."
        />
      ) : null}
      {review.run && review.stages.length > 0 ? (
        <Card>
          <SectionHeader title="Processing stages" />
          {review.stages.map((stage) => (
            <View
              key={stage.stage}
              className="flex-row flex-wrap items-center justify-between gap-2"
            >
              <Text className="font-sans text-sm text-foreground">{stage.label}</Text>
              <Chip {...stageState[stage.status]} />
            </View>
          ))}
        </Card>
      ) : null}
      {!review.canEdit ? (
        <Banner
          title="Estimator review required"
          detail="You can review the evidence and suggestions here. An estimator approves scope and reviews pricing."
        />
      ) : null}
      {failed ? (
        <Banner
          title="Approval could not be confirmed"
          tone="danger"
          detail="Refresh scope to check whether the item was approved."
        />
      ) : null}
      {sections.length === 0 ? (
        <EmptyState
          title="No scope suggestions yet"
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
                state={itemState[item.reviewState]}
                needsReview={item.requiresReview}
                action={
                  canApproveReviewItem(review, item.reviewState) ? (
                    <Button
                      label={sample ? "Approve sample item" : "Approve item"}
                      variant="secondary"
                      busy={approving === item.id}
                      disabled={approving !== null}
                      onPress={() => void approve(item)}
                    />
                  ) : null
                }
              />
            ))}
          </View>
        ))
      )}
      <Button
        label="Refresh scope"
        variant="secondary"
        disabled={approving !== null}
        onPress={onRefresh}
      />
      {canReadReviewEstimate(review) ? (
        <PricedReview
          client={client}
          projectId={projectId}
          canEdit={review.canEdit}
          mock={review.mock || review.run?.mock === true}
          isCurrentCompany={isCurrentCompany}
        />
      ) : null}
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

  if (read.kind === "loading") return <LoadingState label="Loading scope suggestions" />;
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
            "Evidence stays in this phone’s timeline. In Home, check sync, then return to refresh scope.",
          ]
        : [
            "Walkthrough not found on the server",
            "Your local capture is still available. Check the sync status in Home, then try again.",
          ]
      : read.kind === "access"
        ? [
            "Scope access unavailable",
            "The server did not grant access to this walkthrough. Check your active company and sign-in.",
          ]
        : read.kind === "workspace"
          ? [
              "Company setup is incomplete",
              "The server could not confirm the active company. Check company setup in Settings.",
            ]
          : [
              "Scope could not be loaded",
              "Check your connection and try again. Your local evidence is still available.",
            ];
  return (
    <Banner
      title={title}
      detail={detail}
      tone={read.kind === "error" ? "danger" : "warning"}
      action={<Button label="Refresh scope" variant="secondary" onPress={onRefresh} />}
    />
  );
}

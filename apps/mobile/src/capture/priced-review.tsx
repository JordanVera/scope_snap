import {
  Banner,
  Button,
  Card,
  Chip,
  EmptyState,
  LoadingState,
  MoneyText,
  SectionHeader,
} from "@scopesnap/ui-native";
import { TRPCClientError } from "@trpc/client";
import { useLayoutEffect, useState } from "react";
import { Text, View } from "react-native";
import type { createMobileClient } from "@/lib/trpc";
import { canReadReviewEstimate, presentReviewEstimate } from "./review-presenter";
import { groupEstimateByRoom } from "./room-estimate";

type Props = {
  client: ReturnType<typeof createMobileClient>;
  projectId: string;
  canEdit: boolean;
  /** True when the scope behind this draft is sample data from a run with no AI configured. */
  mock?: boolean;
  isCurrentCompany: () => boolean;
};

type PriceRead =
  ReturnType<typeof presentReviewEstimate> | { kind: "loading" } | { kind: "error" };

function EstimateRead({
  client,
  projectId,
  canEdit,
  mock = false,
  isCurrentCompany,
  onRetry,
}: Props & { onRetry: () => void }) {
  const [estimate, setEstimate] = useState<PriceRead>({ kind: "loading" });

  useLayoutEffect(() => {
    const request = new AbortController();
    if (canReadReviewEstimate({ canEdit }) && isCurrentCompany()) {
      void client.estimates.forProject
        .query({ projectId }, { signal: request.signal })
        .then(
          (result) => {
            if (!request.signal.aborted && isCurrentCompany()) {
              setEstimate(presentReviewEstimate({ canEdit }, projectId, result));
            }
          },
          (error: unknown) => {
            if (!request.signal.aborted && isCurrentCompany()) {
              const code =
                error instanceof TRPCClientError ? error.data?.code : undefined;
              setEstimate({
                kind:
                  code === "UNAUTHORIZED" || code === "FORBIDDEN"
                    ? "unavailable"
                    : "error",
              });
            }
          },
        );
    }
    return () => request.abort();
  }, [canEdit, client, isCurrentCompany, projectId]);

  if (estimate.kind === "loading")
    return <LoadingState label="Loading existing estimate" />;
  if (estimate.kind === "empty") {
    return (
      <EmptyState
        title="No priced estimate yet"
        detail="The draft estimate appears here after scope is generated. Unapproved lines stay out of the confirmed total."
      />
    );
  }
  if (estimate.kind === "unavailable") {
    return (
      <Banner
        title="Estimate access unavailable"
        detail="An estimator reviews pricing."
        tone="warning"
      />
    );
  }
  if (estimate.kind === "error") {
    return (
      <Banner
        title="Could not load the existing estimate"
        tone="danger"
        action={
          <Button label="Try estimate again" variant="secondary" onPress={onRetry} />
        }
      />
    );
  }

  const rooms = groupEstimateByRoom(estimate.sections, estimate.lines);
  return (
    <View className="gap-3">
      <SectionHeader
        title={estimate.draft ? "Draft estimate" : estimate.title}
        detail={
          estimate.draft
            ? `Version ${estimate.number} · Unapproved draft. Suggested lines are priced for review and stay out of the confirmed total until you approve them. The app calculates every price from your price book.`
            : `Version ${estimate.number} · Existing project estimate, not generated in this review.`
        }
      />
      {mock ? (
        <Banner
          title="Sample estimate"
          tone="warning"
          detail="This draft comes from sample scope, not from your video. Do not send it to a customer."
        />
      ) : null}
      {rooms.map((room) => (
        <View key={room.id || "other"} className="gap-2">
          <SectionHeader title={room.name} />
          {room.lines.map((line) => (
            <Card key={line.id}>
              <Text
                className="font-sans text-base text-foreground"
                style={{ fontFamily: "Inter_700Bold" }}
              >
                {line.description}
              </Text>
              <Text
                className="font-sans text-sm text-muted"
                style={{ fontVariant: ["tabular-nums"] }}
              >
                {line.quantity} {line.unit}
              </Text>
              {line.customerAmount === null ? (
                <Chip label="Needs a price" tone="warning" />
              ) : (
                <MoneyText amount={line.customerAmount} currency={estimate.currencyCode} />
              )}
              {line.unapproved || line.requiresReview || line.optional || !line.selected ? (
                <View className="flex-row flex-wrap gap-2">
                  {line.unapproved ? <Chip label="Unapproved" tone="warning" /> : null}
                  {line.requiresReview ? <Chip label="Needs review" tone="warning" /> : null}
                  {line.optional ? <Chip label="Optional" /> : null}
                  {!line.selected ? <Chip label="Not included" /> : null}
                </View>
              ) : null}
            </Card>
          ))}
          <Card>
            {room.subtotal === null ? (
              <Chip label={`${room.name} has no prices yet`} tone="warning" />
            ) : (
              <AmountRow
                label={`${room.name} subtotal`}
                amount={room.subtotal}
                currency={estimate.currencyCode}
              />
            )}
            {room.subtotal !== null && room.unpricedCount > 0 ? (
              <Chip
                label={`${room.unpricedCount} ${room.unpricedCount === 1 ? "line needs" : "lines need"} a price`}
                tone="warning"
              />
            ) : null}
          </Card>
        </View>
      ))}
      <Card>
        <AmountRow
          label="Subtotal"
          amount={estimate.subtotal}
          currency={estimate.currencyCode}
        />
        <AmountRow label="Tax" amount={estimate.tax} currency={estimate.currencyCode} />
        <AmountRow
          label="Confirmed total"
          amount={estimate.total}
          currency={estimate.currencyCode}
          emphasis
        />
      </Card>
    </View>
  );
}

function AmountRow({
  label,
  amount,
  currency,
  emphasis,
}: Parameters<typeof MoneyText>[0] & { label: string }) {
  return (
    <View className="flex-row flex-wrap items-baseline justify-between gap-2">
      <Text className="font-sans text-base text-foreground">{label}</Text>
      <MoneyText amount={amount} currency={currency} emphasis={emphasis} />
    </View>
  );
}

export function PricedReview(props: Props) {
  const [generation, setGeneration] = useState(0);
  if (!canReadReviewEstimate({ canEdit: props.canEdit })) return null;
  return (
    <EstimateRead
      {...props}
      key={`${props.projectId}:${generation}`}
      onRetry={() => setGeneration((value) => value + 1)}
    />
  );
}

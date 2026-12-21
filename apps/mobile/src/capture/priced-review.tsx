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

type Props = {
  client: ReturnType<typeof createMobileClient>;
  projectId: string;
  canEdit: boolean;
  isCurrentCompany: () => boolean;
};

type PriceRead =
  ReturnType<typeof presentReviewEstimate> | { kind: "loading" } | { kind: "error" };

function EstimateRead({
  client,
  projectId,
  canEdit,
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
        detail="This project does not have a priced draft or saved estimate version."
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

  return (
    <View className="gap-3">
      <SectionHeader
        title={estimate.title}
        detail={`Version ${estimate.number} · Existing project estimate, not generated in this review.`}
      />
      {estimate.lines.map((line) => (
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
          {line.requiresReview || line.optional || !line.selected ? (
            <View className="flex-row flex-wrap gap-2">
              {line.requiresReview ? <Chip label="Needs review" tone="warning" /> : null}
              {line.optional ? <Chip label="Optional" /> : null}
              {!line.selected ? <Chip label="Not included" /> : null}
            </View>
          ) : null}
        </Card>
      ))}
      <Card>
        <AmountRow
          label="Subtotal"
          amount={estimate.subtotal}
          currency={estimate.currencyCode}
        />
        <AmountRow label="Tax" amount={estimate.tax} currency={estimate.currencyCode} />
        <AmountRow
          label="Customer total"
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

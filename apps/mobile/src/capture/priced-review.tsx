import { Button } from "@scopesnap/ui-native";
import type { EstimateView } from "@scopesnap/validators";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { errorMessage } from "@/lib/trpc";
import { useCompanyClient } from "@/lib/use-company-client";

export function PricedReview({ projectId }: { projectId: string }) {
  const client = useCompanyClient();
  const [estimate, setEstimate] = useState<EstimateView | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setEstimate(await client.estimates.forProject.query({ projectId }));
      setMessage(null);
    } catch (error) {
      setEstimate(null);
      const text = errorMessage(error);
      setMessage(text.includes("permission") ? "An estimator reviews this price." : text);
    }
  }, [client, projectId]);

  const lines = estimate?.version?.lines ?? [];

  return (
    <View className="gap-3">
      <Text className="font-sans text-base text-foreground">Priced draft</Text>
      <Button label="Load estimate" onPress={() => void load()} />
      {message ? <Text className="font-sans text-sm text-muted">{message}</Text> : null}
      {estimate && !estimate.canEdit ? (
        <Text className="font-sans text-sm text-muted">An estimator reviews this price.</Text>
      ) : null}
      {lines.map((line) => (
        <View key={line.id} className="gap-1 rounded-md border border-border bg-surface px-4 py-3">
          <Text className="font-sans text-base text-foreground">{line.description}</Text>
          <Text className="font-sans text-sm text-muted">
            {line.customerAmount === null ? "Needs a price" : line.customerAmount}
            {line.requiresReview ? " · requires review" : ""}
          </Text>
        </View>
      ))}
      {estimate?.version ? (
        <Text className="font-sans text-base text-foreground">Total {estimate.version.total}</Text>
      ) : null}
    </View>
  );
}

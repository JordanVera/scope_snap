import { Button } from "@scopesnap/ui-native";
import type { ScopeReview } from "@scopesnap/validators";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { errorMessage } from "@/lib/trpc";
import { useCompanyClient } from "@/lib/use-company-client";

export function ScopeApprovalList({ walkthroughId }: { walkthroughId: string }) {
  const client = useCompanyClient();
  const [review, setReview] = useState<ScopeReview | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setReview(await client.scope.review.query({ walkthroughId }));
      setMessage(null);
    } catch (error) {
      setMessage(errorMessage(error));
    }
  }, [client, walkthroughId]);

  async function approve(id: string) {
    try {
      await client.scope.approveItem.mutate({ id });
      await load();
    } catch (error) {
      setMessage(errorMessage(error));
    }
  }

  return (
    <View className="gap-3">
      <Text className="font-sans text-base text-foreground">Scope suggestions</Text>
      <Button label="Load scope" onPress={() => void load()} />
      {message ? <Text className="font-sans text-sm text-muted">{message}</Text> : null}
      {review?.mock ? (
        <Text className="font-sans text-sm text-muted">Sample — AI is not configured. This is not a finished estimate.</Text>
      ) : null}
      {review && !review.canEdit ? (
        <Text className="font-sans text-sm text-muted">An estimator still has to review these suggestions.</Text>
      ) : null}
      {review?.sections.flatMap((section) => section.items).map((item) => (
        <View key={item.id} className="gap-1 rounded-md border border-border bg-surface px-4 py-3">
          <Text className="font-sans text-base text-foreground">{item.title}</Text>
          <Text className="font-sans text-sm text-muted">
            {item.reviewState}
            {item.requiresReview ? " · requires review" : ""}
          </Text>
          {review?.canEdit && item.reviewState === "SUGGESTED" ? (
            <Button label="Approve" onPress={() => void approve(item.id)} />
          ) : null}
        </View>
      ))}
    </View>
  );
}

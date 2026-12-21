import { useAuth } from "@clerk/expo";
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Screen,
  SectionHeader,
} from "@scopesnap/ui-native";
import { router } from "expo-router";
import { useLocalWorkspace } from "@/capture/use-local-workspace";

export default function EstimatesScreen() {
  const { orgId } = useAuth();
  const { current } = useLocalWorkspace(orgId);
  const target = current.kind === "ready" ? current.latestReview : null;
  return (
    <Screen
      title="Estimates"
      eyebrow="Project pricing"
      subtitle="Priced drafts live in walkthrough review."
      scroll
    >
      {target ? (
        <Card selected>
          <Chip label="Latest review on this phone" tone="neutral" />
          <SectionHeader
            title={target.projectName}
            detail="Open the evidence and scope. Estimators and company admins can check available customer pricing online."
          />
          <Button
            label="Open walkthrough review"
            onPress={() => router.push(`/review/${target.id}`)}
          />
        </Card>
      ) : (
        <EmptyState
          title={orgId ? "Start with a walkthrough" : "Choose a company"}
          detail={
            orgId
              ? "This phone doesn’t list company estimates. Open Capture to find a walkthrough. Customer pricing, when available, needs a connection and estimating access."
              : "Select your company before opening a walkthrough review."
          }
          action={
            <Button
              label={orgId ? "Open Capture" : "Open Settings"}
              onPress={() => router.push(orgId ? "/capture" : "/settings")}
            />
          }
        />
      )}
    </Screen>
  );
}

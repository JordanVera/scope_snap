import { Screen } from "@scopesnap/ui-native";
import { Text } from "react-native";

export default function EstimatesScreen() {
  return (
    <Screen title="Estimates" subtitle="Drafts and proposals will be reviewed here.">
      <Text className="font-sans text-base text-muted">
        The estimating engine is not implemented. Financial figures are not shown because
        there is no estimate to authorize.
      </Text>
    </Screen>
  );
}

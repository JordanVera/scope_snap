import { Tabs } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const labels: Record<string, string> = {
  index: "Home",
  projects: "Projects",
  capture: "Capture",
  estimates: "Estimates",
  workspace: "Workspace",
};

function TabBar({
  state,
  navigateToTab,
}: {
  state: { index: number; routes: { key: string; name: string }[] };
  navigateToTab: (routeKey: string) => void;
}) {
  const insets = useSafeAreaInsets();

  return (
    <View
      className="flex-row items-end border-t border-border bg-surface px-2 pt-2"
      style={{ paddingBottom: Math.max(insets.bottom, 12) }}
    >
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const isCapture = route.name === "capture";
        return (
          <Pressable
            key={route.key}
            accessibilityRole="button"
            accessibilityState={{ selected: focused }}
            onPress={() => navigateToTab(route.key)}
            className={
              isCapture
                ? "mx-1 min-h-14 flex-1 items-center justify-center rounded-md bg-primary active:bg-primary-hover"
                : "min-h-12 flex-1 items-center justify-center"
            }
          >
            <Text
              className={
                isCapture
                  ? "font-sans text-xs text-primary-foreground"
                  : focused
                    ? "font-sans text-xs text-foreground"
                    : "font-sans text-xs text-muted"
              }
            >
              {labels[route.name] ?? route.name}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => (
        <TabBar state={props.state} navigateToTab={props.navigateToTab} />
      )}
      screenOptions={{ headerShown: false }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="projects" />
      <Tabs.Screen name="capture" />
      <Tabs.Screen name="estimates" />
      <Tabs.Screen name="workspace" />
    </Tabs>
  );
}

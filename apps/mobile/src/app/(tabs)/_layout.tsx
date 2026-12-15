import { palette } from "@scopesnap/design-tokens";
import { Tabs } from "expo-router";
import { Pressable, Text, useColorScheme, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Circle, Path, Svg } from "react-native-svg";

const labels: Record<string, string> = {
  index: "Home",
  projects: "Projects",
  capture: "Capture",
  estimates: "Estimates",
  settings: "Settings",
};

function TabGlyph({ name, color }: { name: string; color: string }) {
  const stroke = {
    stroke: color,
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };

  return (
    <Svg
      accessibilityElementsHidden
      fill="none"
      height={22}
      importantForAccessibility="no-hide-descendants"
      viewBox="0 0 24 24"
      width={22}
    >
      {name === "index" ? (
        <>
          <Path {...stroke} d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" />
          <Path
            {...stroke}
            d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"
          />
        </>
      ) : null}
      {name === "projects" ? (
        <Path
          {...stroke}
          d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"
        />
      ) : null}
      {name === "capture" ? (
        <>
          <Path
            {...stroke}
            d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"
          />
          <Circle {...stroke} cx="12" cy="13" r="3" />
        </>
      ) : null}
      {name === "estimates" ? (
        <>
          <Path {...stroke} d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
          <Path {...stroke} d="M14 2v4a2 2 0 0 0 2 2h4" />
          <Path {...stroke} d="M8 13h8" />
          <Path {...stroke} d="M8 17h5" />
        </>
      ) : null}
      {name === "settings" ? (
        <>
          <Path
            {...stroke}
            d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
          />
          <Circle {...stroke} cx="12" cy="12" r="3" />
        </>
      ) : null}
    </Svg>
  );
}

function tabInk(name: string, focused: boolean, light: boolean) {
  if (name === "capture") {
    return palette.primaryForeground;
  }
  if (focused) {
    return palette.primary;
  }
  return light ? palette.light.muted : palette.muted;
}

function TabBar({
  state,
  navigateToTab,
}: {
  state: { index: number; routes: { key: string; name: string }[] };
  navigateToTab: (routeKey: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const light = useColorScheme() === "light";

  return (
    <View
      className="flex-row items-end border-t border-border bg-surface pt-2"
      style={{
        paddingBottom: Math.max(insets.bottom, 12),
        paddingLeft: Math.max(insets.left, 8),
        paddingRight: Math.max(insets.right, 8),
      }}
    >
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const isCapture = route.name === "capture";
        const label = labels[route.name] ?? route.name;
        return (
          <Pressable
            key={route.key}
            accessibilityLabel={label}
            accessibilityRole="button"
            accessibilityState={{ selected: focused }}
            onPress={() => navigateToTab(route.key)}
            className={
              isCapture
                ? "mx-1 min-h-16 flex-1 items-center justify-center gap-1 rounded-md bg-primary px-1 active:bg-primary-hover"
                : "min-h-16 flex-1 items-center justify-center gap-1 px-1"
            }
          >
            <TabGlyph name={route.name} color={tabInk(route.name, focused, light)} />
            <Text
              numberOfLines={1}
              className={
                isCapture
                  ? "font-sans text-xs text-primary-foreground"
                  : focused
                    ? "font-sans text-xs text-primary"
                    : "font-sans text-xs text-muted"
              }
            >
              {label}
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
      <Tabs.Screen name="settings" />
    </Tabs>
  );
}

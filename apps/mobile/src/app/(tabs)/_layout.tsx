import { useFieldTheme } from "@scopesnap/ui-native";
import { Tabs } from "expo-router";
import { Camera, FileText, FolderClosed, House, Settings } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const items = {
  index: { label: "Home", Icon: House },
  projects: { label: "Projects", Icon: FolderClosed },
  capture: { label: "Capture", Icon: Camera },
  estimates: { label: "Estimates", Icon: FileText },
  settings: { label: "Settings", Icon: Settings },
};

function isTab(name: string): name is keyof typeof items {
  return Object.prototype.hasOwnProperty.call(items, name);
}

function TabBar({
  state,
  navigateToTab,
}: {
  state: { index: number; routes: { key: string; name: string }[] };
  navigateToTab: (routeKey: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const theme = useFieldTheme();
  return (
    <View
      className="border-t border-border bg-surface"
      style={{
        paddingBottom: Math.max(insets.bottom, 8),
        paddingLeft: Math.max(insets.left, 4),
        paddingRight: Math.max(insets.right, 4),
        shadowColor: "#06101c",
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.18,
        shadowRadius: 16,
      }}
    >
      <View
        accessibilityRole="tablist"
        className="w-full max-w-[680px] flex-row self-center py-1"
      >
        {state.routes.map((route, index) => {
          if (!isTab(route.name)) return null;
          const { label, Icon } = items[route.name];
          const selected = index === state.index;
          const capture = route.name === "capture";
          return (
            <Pressable
              key={route.key}
              onPress={() => navigateToTab(route.key)}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              className="min-h-14 min-w-12 flex-1 items-center justify-center gap-1 px-0.5 py-1"
            >
              <View
                className={
                  capture
                    ? "min-h-8 min-w-12 items-center justify-center rounded-full bg-primary"
                    : selected
                      ? "min-h-8 min-w-12 items-center justify-center rounded-full bg-accent"
                      : "min-h-8 min-w-12 items-center justify-center rounded-full"
                }
                style={
                  selected
                    ? {
                        shadowColor: theme.action,
                        shadowRadius: 10,
                        shadowOpacity: 0.45,
                        shadowOffset: { width: 0, height: 1 },
                        elevation: 3,
                      }
                    : undefined
                }
              >
                <Icon
                  size={20}
                  strokeWidth={selected ? 2.4 : 1.8}
                  color={capture ? theme.onAction : selected ? theme.action : theme.muted}
                />
              </View>
              <Text
                className={
                  selected
                    ? "text-center font-sans text-xs text-primary"
                    : "text-center font-sans text-xs text-muted"
                }
                style={{ fontFamily: selected ? "Inter_700Bold" : "Inter_500Medium" }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={({ state, navigateToTab }) => (
        <TabBar state={state} navigateToTab={navigateToTab} />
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

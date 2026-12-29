import {
  ChromeProvider,
  GlassSurface,
  TAB_BAR_HEIGHT,
  useFieldTheme,
} from "@scopesnap/ui-native";
import { Tabs, usePathname } from "expo-router";
import { Camera, FileText, House } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const items = {
  index: { label: "Home", Icon: House },
  capture: { label: "Capture", Icon: Camera },
  estimates: { label: "Estimates", Icon: FileText },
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
      pointerEvents="box-none"
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        paddingBottom: Math.max(insets.bottom, 10),
        paddingLeft: Math.max(insets.left, 14),
        paddingRight: Math.max(insets.right, 14),
      }}
    >
      <GlassSurface
        radius={999}
        interactive
        style={{
          minHeight: TAB_BAR_HEIGHT,
          width: "100%",
          maxWidth: 680,
          alignSelf: "center",
          paddingHorizontal: 8,
          paddingVertical: 6,
        }}
      >
        <View
          accessibilityRole="tablist"
          className="w-full flex-row items-center"
        >
          {state.routes.map((route, index) => {
            if (!isTab(route.name)) return null;
            const { label, Icon } = items[route.name];
            const selected = index === state.index;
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
                    selected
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
                    color={selected ? theme.label : theme.muted}
                  />
                </View>
                <Text
                  className={
                    selected
                      ? "text-center font-sans text-xs text-label"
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
      </GlassSurface>
    </View>
  );
}

export default function TabsLayout() {
  const pathname = usePathname();
  const settings = pathname === "/settings" || pathname.endsWith("/settings");
  return (
    <ChromeProvider overlayTabBar={!settings}>
      <Tabs
        tabBar={({ state, navigateToTab }) =>
          settings ? null : <TabBar state={state} navigateToTab={navigateToTab} />
        }
        screenOptions={{
          headerShown: false,
          tabBarStyle: {
            position: "absolute",
            backgroundColor: "transparent",
            borderTopWidth: 0,
            elevation: 0,
          },
        }}
      >
        <Tabs.Screen name="index" />
        <Tabs.Screen name="projects" options={{ href: null }} />
        <Tabs.Screen name="capture" />
        <Tabs.Screen name="estimates" />
        <Tabs.Screen name="settings" options={{ href: null }} />
      </Tabs>
    </ChromeProvider>
  );
}

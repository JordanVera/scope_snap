import { ArrowLeft } from "lucide-react-native";
import {
  createContext,
  useContext,
  type ReactNode,
} from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassSurface } from "./glass";
import { useFieldTheme } from "./theme";

export const TOP_BAR_HEIGHT = 58;
export const TAB_BAR_HEIGHT = 68;

type ChromeValue = {
  trailing?: ReactNode;
  overlayTabBar?: boolean;
  hideTopBar?: boolean;
};

const ChromeContext = createContext<ChromeValue>({});

export function ChromeProvider({
  trailing,
  overlayTabBar,
  hideTopBar,
  children,
}: {
  trailing?: ReactNode;
  overlayTabBar?: boolean;
  hideTopBar?: boolean;
  children: ReactNode;
}) {
  const parent = useContext(ChromeContext);
  return (
    <ChromeContext.Provider
      value={{
        trailing: trailing ?? parent.trailing,
        overlayTabBar: overlayTabBar ?? parent.overlayTabBar,
        hideTopBar: hideTopBar ?? parent.hideTopBar,
      }}
    >
      {children}
    </ChromeContext.Provider>
  );
}

export function useChrome() {
  return useContext(ChromeContext);
}

export function chromeTopInset(top: number) {
  return top + 8 + TOP_BAR_HEIGHT + 12;
}

export function chromeBottomInset(bottom: number, overlayTabBar?: boolean) {
  if (overlayTabBar) return TAB_BAR_HEIGHT + Math.max(bottom, 10) + 18;
  return Math.max(bottom, 12) + 12;
}

export function TopBar({
  title,
  onBack,
  trailing,
  action,
}: {
  title?: string;
  onBack?: () => void;
  trailing?: ReactNode | null;
  action?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const theme = useFieldTheme();
  const chrome = useChrome();
  const end = trailing === undefined ? chrome.trailing : trailing;

  if (chrome.hideTopBar) return null;

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        zIndex: 20,
        paddingTop: insets.top + 8,
        paddingLeft: insets.left + 14,
        paddingRight: insets.right + 14,
      }}
    >
      <GlassSurface
        radius={999}
        interactive
        style={{
          minHeight: TOP_BAR_HEIGHT,
          width: "100%",
          maxWidth: 680,
          alignSelf: "center",
          paddingLeft: onBack ? 6 : 18,
          paddingRight: 8,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
        }}
      >
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={onBack}
            className="min-h-12 min-w-12 items-center justify-center rounded-full"
          >
            <ArrowLeft color={theme.ink} size={22} />
          </Pressable>
        ) : null}
        {title ? (
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            className="min-w-0 flex-1 font-display text-2xl tracking-tight text-foreground"
          >
            {title}
          </Text>
        ) : (
          <View className="flex-1" />
        )}
        {action}
        {end}
      </GlassSurface>
    </View>
  );
}

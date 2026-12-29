import { BlurView } from "expo-blur";
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import {
  type ComponentRef,
  type ReactNode,
  type RefObject,
  useEffect,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useFieldTheme } from "./theme";

export function liquidGlassAvailable(): boolean {
  if (Platform.OS !== "ios") return false;
  try {
    return isGlassEffectAPIAvailable() && isLiquidGlassAvailable();
  } catch {
    return false;
  }
}

export function useReduceTransparency() {
  const [reduceTransparency, setReduceTransparency] = useState(false);

  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceTransparencyEnabled().then((enabled) => {
      if (live) setReduceTransparency(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      setReduceTransparency,
    );
    return () => {
      live = false;
      subscription.remove();
    };
  }, []);

  return reduceTransparency;
}

export function GlassBackdrop({
  blurTarget,
  intensity = 72,
}: {
  blurTarget?: RefObject<ComponentRef<typeof View> | null>;
  intensity?: number;
}) {
  const theme = useFieldTheme();
  const reduceTransparency = useReduceTransparency();

  if (reduceTransparency) {
    return (
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: theme.light
              ? "rgba(246, 241, 235, 0.92)"
              : "rgba(0, 0, 0, 0.88)",
          },
        ]}
      />
    );
  }

  if (liquidGlassAvailable()) {
    return (
      <GlassView
        pointerEvents="none"
        glassEffectStyle="regular"
        colorScheme={theme.light ? "light" : "dark"}
        tintColor={theme.light ? "rgba(246, 241, 235, 0.28)" : "rgba(0, 0, 0, 0.32)"}
        style={StyleSheet.absoluteFill}
      />
    );
  }

  return (
    <BlurView
      pointerEvents="none"
      intensity={intensity}
      tint={theme.light ? "light" : "dark"}
      blurTarget={blurTarget}
      blurMethod="dimezisBlurView"
      style={StyleSheet.absoluteFill}
    />
  );
}

export function GlassSurface({
  children,
  style,
  radius = 22,
  interactive = false,
  glassStyle = "regular",
  blurTarget,
  padded = false,
  pointerEvents = "box-none",
}: {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  radius?: number;
  interactive?: boolean;
  glassStyle?: "clear" | "regular";
  blurTarget?: RefObject<ComponentRef<typeof View> | null>;
  padded?: boolean;
  pointerEvents?: "auto" | "none" | "box-none" | "box-only";
}) {
  const theme = useFieldTheme();
  const reduceTransparency = useReduceTransparency();
  const glass = liquidGlassAvailable() && !reduceTransparency;
  const fill = reduceTransparency
    ? theme.light
      ? "rgba(255, 255, 255, 0.96)"
      : "rgba(18, 18, 18, 0.96)"
    : "transparent";
  const frame: ViewStyle = {
    borderRadius: radius,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.light ? "rgba(28, 25, 23, 0.12)" : "rgba(245, 240, 234, 0.16)",
    backgroundColor: fill,
  };
  const content = padded ? <View style={{ padding: 16, gap: 12 }}>{children}</View> : children;

  if (glass) {
    return (
      <GlassView
        pointerEvents={pointerEvents}
        glassEffectStyle={glassStyle}
        isInteractive={interactive}
        colorScheme={theme.light ? "light" : "dark"}
        tintColor={theme.light ? "rgba(255, 255, 255, 0.34)" : "rgba(18, 18, 18, 0.38)"}
        style={[frame, style]}
      >
        {content}
      </GlassView>
    );
  }

  return (
    <View pointerEvents={pointerEvents} style={[frame, style]}>
      {reduceTransparency ? null : (
        <BlurView
          pointerEvents="none"
          intensity={64}
          tint={theme.light ? "light" : "dark"}
          blurTarget={blurTarget}
          blurMethod="dimezisBlurView"
          style={StyleSheet.absoluteFill}
        />
      )}
      {content}
    </View>
  );
}

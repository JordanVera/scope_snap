import { Atmosphere, GlassSurface, useFieldTheme } from "@scopesnap/ui-native";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import {
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Defs,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
  Svg,
} from "react-native-svg";
import { BrandMark } from "@/components/brand-mark";

const fadeIn = FadeIn.duration(260).reduceMotion(ReduceMotion.System);

export function BrandStage({
  children,
  heading,
  subtitle,
  compactHero = false,
}: {
  children?: ReactNode;
  heading?: string;
  subtitle?: string;
  compactHero?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const theme = useFieldTheme();
  const keyboardOpen = useKeyboardOpen();
  const usableHeight = height - insets.top - insets.bottom;
  const tight = usableHeight < 700;
  const collapsed = compactHero || keyboardOpen || usableHeight < 580;

  return (
    <View className="flex-1 bg-background">
      <Atmosphere grid />
      <ScrollView
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
        contentInsetAdjustmentBehavior="never"
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: keyboardOpen ? "flex-start" : "center",
          paddingTop: insets.top + (collapsed ? 10 : 24),
          paddingBottom: insets.bottom + 24,
          paddingLeft: insets.left + 20,
          paddingRight: insets.right + 20,
        }}
      >
        <View
          className="w-full max-w-[480px] self-center"
          style={{ gap: collapsed ? 10 : tight ? 18 : 28 }}
        >
          {collapsed ? <CompactHero /> : <ExpandedHero tight={tight} />}
          {heading || children ? (
            <Animated.View
              entering={fadeIn}
              style={{
                shadowColor: theme.light ? theme.ink : theme.background,
                shadowOpacity: theme.light ? 0.15 : 0.55,
                shadowRadius: 22,
                shadowOffset: { width: 0, height: 8 },
                elevation: 4,
              }}
            >
              <GlassSurface radius={22}>
                <View className={collapsed || tight ? "gap-3 p-4" : "gap-4 p-5"}>
                  <PanelScrim />
                  {heading ? (
                    <View className="gap-1">
                      <Text
                        accessibilityRole="header"
                        className="font-display text-2xl tracking-tight text-foreground"
                      >
                        {heading}
                      </Text>
                      {subtitle ? (
                        <Text className="font-sans text-sm leading-5 text-muted">
                          {subtitle}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                  {children}
                </View>
              </GlassSurface>
            </Animated.View>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

function ExpandedHero({ tight }: { tight: boolean }) {
  return (
    <View className="items-center gap-3">
      <Viewfinder size={tight ? 102 : 138} />
      <Wordmark size={tight ? "medium" : "large"} />
      <Text className="text-center font-sans text-xs uppercase tracking-widest text-muted">
        Capture. Estimate. Propose. Win.
      </Text>
    </View>
  );
}

function CompactHero() {
  return (
    <View className="flex-row items-center justify-center gap-3 py-1">
      <BrandMark decorative size={28} />
      <Wordmark size="small" />
    </View>
  );
}

function Wordmark({ size }: { size: "small" | "medium" | "large" }) {
  return (
    <Text
      className={
        size === "large"
          ? "shrink text-center text-5xl tracking-tight text-foreground"
          : size === "medium"
            ? "shrink text-center text-4xl tracking-tight text-foreground"
            : "shrink text-center text-2xl tracking-tight text-foreground"
      }
      style={{ fontFamily: "Sora_700Bold" }}
    >
      Scope<Text className="text-label">Snap</Text>
    </Text>
  );
}

function Viewfinder({ size }: { size: number }) {
  const theme = useFieldTheme();
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="items-center justify-center"
      style={{ width: size, height: size }}
    >
      <Glow size={size * 2.2} />
      <View className="absolute inset-2 rounded-lg border border-border bg-surface/75" />
      <ScanLine size={size} />
      <BrandMark decorative size={Math.round(size * 0.52)} />
      <View style={StyleSheet.absoluteFill}>
        <Svg height={size} width={size} viewBox="0 0 120 120">
          <Path
            d="M4 28V12Q4 4 12 4H28 M92 4H108Q116 4 116 12V28 M116 92V108Q116 116 108 116H92 M28 116H12Q4 116 4 108V92"
            fill="none"
            stroke={theme.label}
            strokeWidth={2}
            strokeLinecap="round"
          />
        </Svg>
      </View>
    </View>
  );
}

function PanelScrim() {
  const theme = useFieldTheme();
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="absolute top-0 right-0 left-0 h-20 overflow-hidden rounded-t-lg"
    >
      <Svg height="100%" width="100%">
        <Defs>
          <LinearGradient id="auth-panel-wash" x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop
              offset="0"
              stopColor={theme.wash}
              stopOpacity={theme.light ? 0.12 : 0.16}
            />
            <Stop offset="1" stopColor={theme.wash} stopOpacity={0} />
          </LinearGradient>
          <LinearGradient id="auth-panel-edge" x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset="0" stopColor={theme.action} stopOpacity={0} />
            <Stop offset="0.33" stopColor={theme.action} stopOpacity={0.7} />
            <Stop offset="0.72" stopColor={theme.wash} stopOpacity={0.56} />
            <Stop offset="1" stopColor={theme.wash} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect fill="url(#auth-panel-wash)" height="100%" width="100%" />
        <Rect fill="url(#auth-panel-edge)" height={2} width="100%" />
      </Svg>
    </View>
  );
}

function Glow({ size }: { size: number }) {
  const theme = useFieldTheme();
  return (
    <View className="absolute" style={{ width: size, height: size }}>
      <Svg height={size} width={size}>
        <Defs>
          <RadialGradient cx="50%" cy="50%" id="auth-mark-glow" r="50%">
            <Stop
              offset="0"
              stopColor={theme.action}
              stopOpacity={theme.light ? 0.24 : 0.42}
            />
            <Stop
              offset="0.52"
              stopColor={theme.action}
              stopOpacity={theme.light ? 0.12 : 0.22}
            />
            <Stop
              offset="0.76"
              stopColor={theme.wash}
              stopOpacity={theme.light ? 0.09 : 0.16}
            />
            <Stop offset="1" stopColor={theme.wash} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect fill="url(#auth-mark-glow)" height={size} width={size} />
      </Svg>
    </View>
  );
}

function ScanLine({ size }: { size: number }) {
  const theme = useFieldTheme();
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(reduceMotion ? 0.68 : 0);
  const trail = 20;
  const inset = 14;
  const width = size - inset * 2;

  useEffect(() => {
    if (!reduceMotion) {
      progress.value = withTiming(0.68, {
        duration: 650,
        easing: Easing.out(Easing.cubic),
        reduceMotion: ReduceMotion.System,
      });
    }
    return () => cancelAnimation(progress);
  }, [progress, reduceMotion]);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: inset + progress.value * (size - inset * 2 - trail) }],
  }));

  return (
    <Animated.View
      style={[{ position: "absolute", top: 0, left: inset, width, height: trail }, style]}
    >
      <Svg height={trail} width={width}>
        <Defs>
          <LinearGradient id="auth-scan-trail" x1="0%" x2="0%" y1="0%" y2="100%">
            <Stop offset="0" stopColor={theme.action} stopOpacity={0} />
            <Stop offset="1" stopColor={theme.action} stopOpacity={0.13} />
          </LinearGradient>
          <LinearGradient id="auth-scan-beam" x1="0%" x2="100%" y1="0%" y2="0%">
            <Stop offset="0" stopColor={theme.action} stopOpacity={0} />
            <Stop offset="0.5" stopColor={theme.action} stopOpacity={0.72} />
            <Stop offset="1" stopColor={theme.action} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect fill="url(#auth-scan-trail)" height={trail - 1} width={width} />
        <Rect fill="url(#auth-scan-beam)" height={1} width={width} y={trail - 1} />
      </Svg>
    </Animated.View>
  );
}

function useKeyboardOpen() {
  const [open, setOpen] = useState(() => Keyboard.isVisible());

  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const shown = Keyboard.addListener(showEvent, () => setOpen(true));
    const hidden = Keyboard.addListener(hideEvent, () => setOpen(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  return open;
}

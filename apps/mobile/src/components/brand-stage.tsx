import { palette } from "@scopesnap/design-tokens";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  useColorScheme,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  FadeInDown,
  FadeInUp,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Defs,
  LinearGradient,
  Path,
  Pattern,
  RadialGradient,
  Rect,
  Stop,
  Svg,
} from "react-native-svg";
import { BrandMark } from "@/components/brand-mark";

const gridSpacing = 32;

export function useCompactAuth() {
  const { height } = useWindowDimensions();
  return height < 760;
}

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
  const light = useColorScheme() === "light";
  const tight = useCompactAuth();
  const keyboardOpen = useKeyboardOpen();
  const collapsed = compactHero || keyboardOpen;
  const frame = tight ? 104 : 148;

  return (
    <View className="flex-1 bg-background">
      <Backdrop light={light} />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1"
        style={{
          paddingTop: insets.top + (tight ? 8 : 16),
          paddingBottom: insets.bottom + (tight ? 12 : 20),
          paddingLeft: Math.max(insets.left, 20),
          paddingRight: Math.max(insets.right, 20),
        }}
      >
        <View className="flex-1 items-center justify-center" style={{ minHeight: 0 }}>
          {collapsed ? (
            <CompactHero />
          ) : (
            <Animated.View
              entering={FadeInUp.duration(700).reduceMotion(ReduceMotion.System)}
              style={{ alignItems: "center" }}
            >
              <Viewfinder size={frame} />
              <Text
                accessibilityRole="header"
                className={
                  tight ? "mt-5 text-4xl tracking-tight" : "mt-7 text-5xl tracking-tight"
                }
                style={{ fontFamily: "Sora_700Bold" }}
              >
                <Text className="text-foreground">Scope</Text>
                <Text className="text-primary">Snap</Text>
              </Text>
              <Text
                className={
                  tight
                    ? "mt-1 font-sans text-sm uppercase tracking-widest text-muted"
                    : "mt-2 font-sans text-sm uppercase tracking-widest text-muted"
                }
              >
                Capture. Estimate. Propose. Win.
              </Text>
            </Animated.View>
          )}
        </View>
        {children ? (
          <Animated.View
            entering={FadeInDown.duration(700)
              .delay(120)
              .reduceMotion(ReduceMotion.System)}
            style={{ flexShrink: 1 }}
          >
            <ScrollView
              alwaysBounceVertical={false}
              bounces={false}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              style={{ flexGrow: 0 }}
            >
              <View
                className={
                  tight
                    ? "gap-3 rounded-md border border-border bg-surface-2 p-5"
                    : "gap-4 rounded-md border border-border bg-surface-2 p-6"
                }
                style={{
                  shadowColor: "#000000",
                  shadowOpacity: light ? 0.12 : 0.5,
                  shadowRadius: 24,
                  shadowOffset: { width: 0, height: 12 },
                  elevation: 10,
                }}
              >
                <View
                  pointerEvents="none"
                  className="absolute left-10 right-10 top-0 h-px bg-primary"
                  style={{ opacity: 0.7 }}
                />
                {heading ? (
                  <View className="gap-1">
                    <Text
                      accessibilityRole="header"
                      className="text-2xl tracking-tight text-foreground"
                      style={{ fontFamily: "Sora_600SemiBold" }}
                    >
                      {heading}
                    </Text>
                    {subtitle ? (
                      <Text className="font-sans text-sm text-muted">{subtitle}</Text>
                    ) : null}
                  </View>
                ) : null}
                {children}
              </View>
            </ScrollView>
          </Animated.View>
        ) : null}
      </KeyboardAvoidingView>
    </View>
  );
}

function CompactHero() {
  return (
    <View className="flex-row items-center gap-3 py-2">
      <BrandMark decorative size={32} />
      <Text
        accessibilityRole="header"
        className="text-2xl tracking-tight"
        style={{ fontFamily: "Sora_700Bold" }}
      >
        <Text className="text-foreground">Scope</Text>
        <Text className="text-primary">Snap</Text>
      </Text>
    </View>
  );
}

function Viewfinder({ size }: { size: number }) {
  const glow = size * 2.4;

  return (
    <View style={{ width: size, height: size }} className="items-center justify-center">
      <Glow size={glow} />
      <ScanLine size={size} />
      <BrandMark decorative size={Math.round(size * 0.5)} />
      <View
        pointerEvents="none"
        className="absolute left-0 top-0 h-7 w-7 rounded-tl-sm border-l-[3px] border-t-[3px] border-primary"
      />
      <View
        pointerEvents="none"
        className="absolute right-0 top-0 h-7 w-7 rounded-tr-sm border-r-[3px] border-t-[3px] border-primary"
      />
      <View
        pointerEvents="none"
        className="absolute bottom-0 left-0 h-7 w-7 rounded-bl-sm border-b-[3px] border-l-[3px] border-primary"
      />
      <View
        pointerEvents="none"
        className="absolute bottom-0 right-0 h-7 w-7 rounded-br-sm border-b-[3px] border-r-[3px] border-primary"
      />
    </View>
  );
}

function Backdrop({ light }: { light: boolean }) {
  const { width, height } = useWindowDimensions();
  const line = light ? palette.light.border : palette.border;
  const base = light ? palette.light.background : palette.background;

  return (
    <Svg
      height={height}
      pointerEvents="none"
      style={{ position: "absolute", top: 0, left: 0 }}
      width={width}
    >
      <Defs>
        <Pattern
          height={gridSpacing}
          id="grid"
          patternUnits="userSpaceOnUse"
          width={gridSpacing}
        >
          <Path
            d={`M ${gridSpacing} 0 L 0 0 0 ${gridSpacing}`}
            fill="none"
            stroke={line}
            strokeWidth={1}
          />
        </Pattern>
        <LinearGradient id="fade" x1="0" x2="0" y1="0" y2="1">
          <Stop offset="0" stopColor={base} stopOpacity={0.35} />
          <Stop offset="0.45" stopColor={base} stopOpacity={0.75} />
          <Stop offset="0.7" stopColor={base} stopOpacity={1} />
        </LinearGradient>
        <RadialGradient cx="50%" cy="0%" id="wash" r="75%">
          <Stop offset="0" stopColor={palette.primary} stopOpacity={light ? 0.14 : 0.2} />
          <Stop offset="1" stopColor={palette.primary} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect fill="url(#grid)" height={height} width={width} x={0} y={0} />
      <Rect fill="url(#fade)" height={height} width={width} x={0} y={0} />
      <Rect fill="url(#wash)" height={height} width={width} x={0} y={0} />
    </Svg>
  );
}

function Glow({ size }: { size: number }) {
  const reduceMotion = useReducedMotion();
  const pulse = useSharedValue(0.75);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(pulse);
      pulse.value = 0.85;
      return;
    }
    pulse.value = withRepeat(
      withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
  }, [pulse, reduceMotion]);

  const style = useAnimatedStyle(() => ({
    opacity: pulse.value,
    transform: [{ scale: 0.92 + pulse.value * 0.08 }],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: "absolute", width: size, height: size }, style]}
    >
      <Svg height={size} width={size}>
        <Defs>
          <RadialGradient cx="50%" cy="50%" id="glow" r="50%">
            <Stop offset="0" stopColor={palette.primary} stopOpacity={0.38} />
            <Stop offset="0.45" stopColor={palette.primary} stopOpacity={0.12} />
            <Stop offset="1" stopColor={palette.primary} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect fill="url(#glow)" height={size} width={size} x={0} y={0} />
      </Svg>
    </Animated.View>
  );
}

function ScanLine({ size }: { size: number }) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  const trail = 28;
  const inset = 10;
  const width = size - inset * 2;

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(progress);
      progress.value = 0.5;
      return;
    }
    progress.value = withRepeat(
      withTiming(1, { duration: 3200, easing: Easing.inOut(Easing.cubic) }),
      -1,
      true,
    );
  }, [progress, reduceMotion]);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: inset + progress.value * (size - inset * 2 - trail) }],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: "absolute", top: 0, left: inset, width, height: trail }, style]}
    >
      <Svg height={trail} width={width}>
        <Defs>
          <LinearGradient id="trail" x1="0" x2="0" y1="0" y2="1">
            <Stop offset="0" stopColor={palette.primary} stopOpacity={0} />
            <Stop offset="1" stopColor={palette.primary} stopOpacity={0.22} />
          </LinearGradient>
          <LinearGradient id="beam" x1="0" x2="1" y1="0" y2="0">
            <Stop offset="0" stopColor={palette.primary} stopOpacity={0} />
            <Stop offset="0.5" stopColor={palette.primary} stopOpacity={1} />
            <Stop offset="1" stopColor={palette.primary} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect fill="url(#trail)" height={trail - 2} width={width} x={0} y={0} />
        <Rect fill="url(#beam)" height={2} width={width} x={0} y={trail - 2} />
      </Svg>
    </Animated.View>
  );
}

function useKeyboardOpen() {
  const [open, setOpen] = useState(false);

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

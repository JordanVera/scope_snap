import { palette } from "@scopesnap/design-tokens";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { ScrollView, Text, useColorScheme, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Path, Svg } from "react-native-svg";
import { BrandMark } from "@/components/brand-mark";

const frameSize = 224;

export function BrandStage({
  children,
  pitch = false,
  scan = false,
}: {
  children?: ReactNode;
  pitch?: boolean;
  scan?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const light = useColorScheme() === "light";
  const gridColor = light ? palette.light.border : palette.border;
  const [frameHeight, setFrameHeight] = useState(frameSize);

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: children ? "flex-start" : "center",
        paddingTop: insets.top + 24,
        paddingBottom: insets.bottom + 24,
        paddingLeft: Math.max(insets.left, 20),
        paddingRight: Math.max(insets.right, 20),
      }}
      keyboardShouldPersistTaps="handled"
    >
      <View className="items-center">
        <View
          className="h-56 w-56 items-center justify-center overflow-hidden"
          onLayout={(event) => {
            const next = event.nativeEvent.layout.height;
            setFrameHeight((current) => (current === next ? current : next));
          }}
        >
          <HairlineGrid color={gridColor} />
          {scan ? <ScanLine distance={frameHeight} /> : null}
          <BrandMark decorative={pitch} />
          <View
            pointerEvents="none"
            className="absolute left-0 top-0 h-8 w-8 border-l-2 border-t-2 border-primary"
          />
          <View
            pointerEvents="none"
            className="absolute right-0 top-0 h-8 w-8 border-r-2 border-t-2 border-primary"
          />
          <View
            pointerEvents="none"
            className="absolute bottom-0 left-0 h-8 w-8 border-b-2 border-l-2 border-primary"
          />
          <View
            pointerEvents="none"
            className="absolute right-0 bottom-0 h-8 w-8 border-b-2 border-r-2 border-primary"
          />
        </View>
        {pitch ? (
          <>
            <Text
              accessibilityRole="header"
              className="mt-8 font-display text-4xl tracking-tight"
            >
              <Text className="text-foreground">Scope</Text>
              <Text className="text-primary">Snap</Text>
            </Text>
            <Text className="mt-3 text-center font-sans text-base text-muted">
              Capture. Estimate. Propose. Win.
            </Text>
            <View className="mt-6 flex-row flex-wrap justify-center gap-2">
              <View className="rounded-md border border-border bg-surface px-3 py-2">
                <Text className="font-sans text-sm text-foreground">Capture</Text>
              </View>
              <View className="rounded-md border border-border bg-surface px-3 py-2">
                <Text className="font-sans text-sm text-foreground">Estimate</Text>
              </View>
              <View className="rounded-md border border-border bg-surface px-3 py-2">
                <Text className="font-sans text-sm text-foreground">Propose</Text>
              </View>
            </View>
          </>
        ) : null}
      </View>
      {children ? <View className="mt-8 gap-4">{children}</View> : null}
    </ScrollView>
  );
}

function HairlineGrid({ color }: { color: string }) {
  return (
    <Svg
      height="100%"
      pointerEvents="none"
      preserveAspectRatio="none"
      style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
      viewBox="0 0 4 4"
      width="100%"
    >
      <Path
        d="M1 0 V4 M2 0 V4 M3 0 V4 M0 1 H4 M0 2 H4 M0 3 H4"
        fill="none"
        stroke={color}
        strokeWidth={0.02}
      />
    </Svg>
  );
}

function ScanLine({ distance }: { distance: number }) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  const travel = useSharedValue(Math.max(distance - 2, 0));

  useEffect(() => {
    travel.value = Math.max(distance - 2, 0);
  }, [distance, travel]);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(progress);
      progress.value = 0.42;
      return;
    }
    progress.value = withRepeat(
      withTiming(1, { duration: 3400, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
  }, [progress, reduceMotion]);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: progress.value * travel.value }],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          left: 16,
          right: 16,
          top: 0,
          height: 2,
          backgroundColor: palette.primary,
          opacity: 0.45,
        },
        style,
      ]}
    />
  );
}

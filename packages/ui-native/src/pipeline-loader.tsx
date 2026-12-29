import { BlurView } from "expo-blur";
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import { Circle, CircleAlert, CircleCheck, LoaderCircle } from "lucide-react-native";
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
  Text,
  View,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFieldTheme } from "./theme";

export type RailStep = {
  id: string;
  label: string;
  detail?: string;
  state: "done" | "active" | "waiting" | "upcoming" | "failed";
};

const ROW = 56;

const stateLabel = {
  active: "In progress",
  waiting: "Waiting",
  failed: "Stopped",
  done: "Done",
  upcoming: "Upcoming",
};

function focusIndex(steps: readonly RailStep[]): number {
  let index = steps.findIndex((step) => step.state === "failed");
  if (index < 0) index = steps.findIndex((step) => step.state === "active");
  if (index < 0) index = steps.findIndex((step) => step.state === "waiting");
  if (index < 0) {
    const lastDone = steps.map((step) => step.state).lastIndexOf("done");
    index = lastDone < 0 ? 0 : lastDone;
  }
  return index;
}

function liquidGlassAvailable(): boolean {
  if (Platform.OS !== "ios") return false;
  try {
    return isGlassEffectAPIAvailable() && isLiquidGlassAvailable();
  } catch {
    return false;
  }
}

function LoaderBackdrop({
  blurTarget,
}: {
  blurTarget?: RefObject<ComponentRef<typeof View> | null>;
}) {
  const theme = useFieldTheme();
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
      intensity={72}
      tint={theme.light ? "light" : "dark"}
      blurTarget={blurTarget}
      blurMethod="dimezisBlurView"
      style={StyleSheet.absoluteFill}
    />
  );
}

function CircleLoader({ color }: { color: string }) {
  const reduced = useReducedMotion();
  const turn = useSharedValue(0);
  useEffect(() => {
    cancelAnimation(turn);
    if (reduced) {
      turn.value = 0;
      return;
    }
    turn.value = withRepeat(
      withTiming(1, { duration: 800, easing: Easing.linear }),
      -1,
      false,
      undefined,
      ReduceMotion.System,
    );
    return () => cancelAnimation(turn);
  }, [reduced, turn]);
  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${turn.value * 360}deg` }],
  }));
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={style}
    >
      <LoaderCircle color={color} size={24} strokeWidth={1.75} />
    </Animated.View>
  );
}

function StepRow({
  step,
  index,
  focus,
  failed,
}: {
  step: RailStep;
  index: number;
  focus: number;
  failed: boolean;
}) {
  const theme = useFieldTheme();
  const distance = Math.abs(index - focus);
  const opacity = Math.max(1 - distance * 0.2, 0);
  const current = index === focus;
  const generating = current && (step.state === "active" || step.state === "waiting");
  const accent = failed && current ? theme.danger : theme.action;
  const color = current ? accent : theme.ink;

  return (
    <View
      style={{
        height: ROW,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        opacity,
      }}
    >
      {step.state === "failed" ? (
        <CircleAlert color={theme.danger} size={24} strokeWidth={1.75} />
      ) : step.state === "done" ? (
        <CircleCheck color={color} size={24} strokeWidth={1.75} />
      ) : generating ? (
        <CircleLoader color={accent} />
      ) : (
        <Circle color={current ? accent : theme.muted} size={24} strokeWidth={1.75} />
      )}
      <Text
        className={current ? "font-display text-xl" : "font-sans text-lg"}
        style={{ color, flexShrink: 1 }}
      >
        {step.label}
      </Text>
    </View>
  );
}

/**
 * Multi-step progress over the current page. The glass backdrop blurs that page.
 * The list is driven by real pipeline state. It has no back or cancel control;
 * the caller decides when to release it and may pass an action, such as retry,
 * as children.
 */
export function PipelineLoader({
  steps,
  footnote,
  blurTarget,
  children,
}: {
  steps: readonly RailStep[];
  footnote?: string;
  blurTarget?: RefObject<ComponentRef<typeof View> | null>;
  children?: ReactNode;
}) {
  const theme = useFieldTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const focus = focusIndex(steps);
  const current = steps[focus];
  const failed = current?.state === "failed";
  const shift = useSharedValue(-focus * ROW);

  useEffect(() => {
    shift.value = withTiming(-focus * ROW, {
      duration: reduced ? 0 : 500,
      easing: Easing.out(Easing.cubic),
      reduceMotion: ReduceMotion.System,
    });
  }, [focus, reduced, shift]);

  const listStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: shift.value }],
  }));

  return (
    <View
      accessibilityViewIsModal
      style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}
    >
      <LoaderBackdrop blurTarget={blurTarget} />
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          paddingTop: insets.top + 12,
          paddingBottom: insets.bottom + 56,
          paddingHorizontal: 28,
        }}
      >
        <View
          style={{ height: ROW * 5, width: "100%", maxWidth: 360, overflow: "hidden" }}
          accessible
          accessibilityLiveRegion="polite"
          accessibilityLabel={
            current
              ? [
                  current.label,
                  `Step ${focus + 1} of ${steps.length}`,
                  stateLabel[current.state],
                  current.detail,
                ]
                  .filter(Boolean)
                  .join(". ")
              : "Processing"
          }
        >
          <Animated.View style={[{ paddingTop: ROW * 2 }, listStyle]}>
            {steps.map((step, index) => (
              <StepRow
                key={step.id}
                step={step}
                index={index}
                focus={focus}
                failed={failed}
              />
            ))}
          </Animated.View>
        </View>

        {current?.detail ? (
          <Text
            className="mt-6 text-center font-sans text-base leading-6 text-muted"
            style={{ maxWidth: 360 }}
          >
            {current.detail}
          </Text>
        ) : null}

        {children ? (
          <View style={{ width: "100%", maxWidth: 360, marginTop: 24 }}>{children}</View>
        ) : null}
      </View>
      {footnote ? (
        <Text
          className="absolute text-center font-sans text-sm text-muted"
          style={{ left: 28, right: 28, bottom: insets.bottom + 20, color: theme.muted }}
        >
          {footnote}
        </Text>
      ) : null}
    </View>
  );
}

import { CircleAlert } from "lucide-react-native";
import { type ReactNode, useEffect } from "react";
import { Text, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  FadeInDown,
  FadeOutUp,
  interpolateColor,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Defs, LinearGradient, RadialGradient, Rect, Stop, Svg } from "react-native-svg";
import type { RailStep } from "./step-rail";
import { Atmosphere, useFieldTheme } from "./theme";

const STAGE = 288;
const FRAME = 128;
const TICKS = 60;
const TICK_RADIUS = 134;
const TRAIL = 44;

const stateLabel = {
  active: "In progress",
  waiting: "Waiting",
  failed: "Stopped",
  done: "Done",
  upcoming: "Upcoming",
};

/** A shared 0 to 1 value that eases back and forth while `run` is true. */
function usePulse(run: boolean, seconds: number, rest = 0) {
  const value = useSharedValue(rest);
  useEffect(() => {
    cancelAnimation(value);
    if (!run) {
      value.value = withTiming(rest, { duration: 400 });
      return;
    }
    value.value = withRepeat(
      withTiming(1, { duration: seconds * 1000, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
      undefined,
      ReduceMotion.System,
    );
    return () => cancelAnimation(value);
  }, [run, seconds, rest, value]);
  return value;
}

function Spin({
  seconds,
  run,
  size,
  reverse = false,
  children,
}: {
  seconds: number;
  run: boolean;
  size: number;
  reverse?: boolean;
  children: ReactNode;
}) {
  const turn = useSharedValue(0);
  useEffect(() => {
    cancelAnimation(turn);
    if (!run) return;
    turn.value = withRepeat(
      withTiming(1, { duration: seconds * 1000, easing: Easing.linear }),
      -1,
      false,
      undefined,
      ReduceMotion.System,
    );
    return () => cancelAnimation(turn);
  }, [run, seconds, turn]);
  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${(reverse ? -360 : 360) * turn.value}deg` }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          width: size,
          height: size,
          left: (STAGE - size) / 2,
          top: (STAGE - size) / 2,
        },
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}

function Dot({ size, color, glow }: { size: number; color: string; glow: boolean }) {
  return (
    <View
      style={{
        alignSelf: "center",
        width: size,
        height: size,
        borderRadius: size,
        backgroundColor: color,
        shadowColor: color,
        shadowOpacity: glow ? 0.95 : 0,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 0 },
      }}
    />
  );
}

function Tick({
  index,
  lit,
  run,
  color,
  dim,
}: {
  index: number;
  lit: boolean;
  run: boolean;
  color: string;
  dim: string;
}) {
  const level = useSharedValue(lit ? 1 : 0);
  useEffect(() => {
    level.value = withDelay(
      lit && run ? index * 14 : 0,
      withTiming(lit ? 1 : 0, { duration: 360, easing: Easing.out(Easing.cubic) }),
    );
  }, [index, level, lit, run]);
  const angle = (index / TICKS) * 360;
  const style = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(level.value, [0, 1], [dim, color]),
    opacity: 0.35 + 0.65 * level.value,
    transform: [
      { rotate: `${angle}deg` },
      { translateY: -TICK_RADIUS },
      { scaleY: 1 + 0.9 * level.value },
    ],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          left: STAGE / 2 - 1,
          top: STAGE / 2 - 5,
          width: 2,
          height: 10,
          borderRadius: 1,
        },
        style,
      ]}
    />
  );
}

function Corner({ at, color }: { at: "tl" | "tr" | "bl" | "br"; color: string }) {
  const top = at === "tl" || at === "tr";
  const left = at === "tl" || at === "bl";
  return (
    <View
      style={{
        position: "absolute",
        width: 28,
        height: 28,
        [top ? "top" : "bottom"]: 0,
        [left ? "left" : "right"]: 0,
        borderColor: color,
        [top ? "borderTopWidth" : "borderBottomWidth"]: 3,
        [left ? "borderLeftWidth" : "borderRightWidth"]: 3,
        [`border${top ? "Top" : "Bottom"}${left ? "Left" : "Right"}Radius`]: 10,
      }}
    />
  );
}

function ScanLine({ run, color }: { run: boolean; color: string }) {
  const sweep = usePulse(run, 1.5, 0.5);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: sweep.value * (FRAME - TRAIL) }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: "absolute", left: 6, right: 6, top: 0, height: TRAIL }, style]}
    >
      <Svg width="100%" height={TRAIL - 2} style={{ position: "absolute", top: 0 }}>
        <Defs>
          <LinearGradient id="trail" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity={0} />
            <Stop offset="1" stopColor={color} stopOpacity={0.38} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#trail)" />
      </Svg>
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: 2,
          borderRadius: 1,
          backgroundColor: color,
          shadowColor: color,
          shadowOpacity: 1,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 0 },
        }}
      />
    </Animated.View>
  );
}

function Glow({ color, pulse }: { color: string; pulse: { value: number } }) {
  const style = useAnimatedStyle(() => ({
    opacity: 0.55 + 0.45 * pulse.value,
    transform: [{ scale: 0.88 + 0.2 * pulse.value }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        { position: "absolute", left: -66, top: -66, width: 420, height: 420 },
        style,
      ]}
    >
      <Svg width={420} height={420}>
        <Defs>
          <RadialGradient id="core" cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor={color} stopOpacity={0.34} />
            <Stop offset="0.45" stopColor={color} stopOpacity={0.12} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="420" height="420" fill="url(#core)" />
      </Svg>
    </Animated.View>
  );
}

/**
 * Full-screen, single-step progress for work the person cannot skip. It has no
 * back or cancel control; the caller decides when to release it and may pass
 * an action, such as retry, as children.
 */
export function PipelineLoader({
  step,
  index,
  total,
  completed,
  footnote,
  children,
}: {
  step: RailStep;
  index: number;
  total: number;
  completed: number;
  footnote?: string;
  children?: ReactNode;
}) {
  const theme = useFieldTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const failed = step.state === "failed";
  const waiting = step.state === "waiting";
  const moving = !reduced && !failed;
  const accent = failed ? theme.danger : theme.action;
  const secondary = failed ? theme.danger : theme.teal;
  const breathe = usePulse(moving, waiting ? 4.2 : 2.4);
  const frame = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + 0.035 * breathe.value }],
  }));
  const litTicks = Math.min(TICKS, Math.round((TICKS * completed) / Math.max(total, 1)));
  const position = `${String(index + 1).padStart(2, "0")} / ${String(total).padStart(2, "0")}`;
  const enter = FadeInDown.duration(520)
    .easing(Easing.out(Easing.cubic))
    .reduceMotion(ReduceMotion.System);
  const leave = FadeOutUp.duration(220).reduceMotion(ReduceMotion.System);

  return (
    <View
      accessibilityViewIsModal
      style={{ flex: 1, backgroundColor: theme.background, overflow: "hidden" }}
    >
      <Atmosphere grid />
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
        <View style={{ width: STAGE, height: STAGE }} importantForAccessibility="no">
          <Glow color={accent} pulse={breathe} />
          {Array.from({ length: TICKS }, (_, tick) => (
            <Tick
              key={tick}
              index={tick}
              lit={tick < litTicks}
              run={!reduced}
              color={accent}
              dim={theme.muted}
            />
          ))}
          <Spin seconds={30} run={moving} size={236}>
            <View
              style={{
                flex: 1,
                borderRadius: 118,
                borderWidth: 1,
                borderStyle: "dashed",
                borderColor: theme.muted,
                opacity: 0.4,
              }}
            />
          </Spin>
          <Spin seconds={waiting ? 9 : 4.2} run={moving} size={236}>
            <Dot size={7} color={secondary} glow />
          </Spin>
          <Spin seconds={waiting ? 14 : 7} run={moving} size={196} reverse>
            <Dot size={5} color={accent} glow />
          </Spin>
          <Animated.View
            style={[
              {
                position: "absolute",
                left: (STAGE - FRAME) / 2,
                top: (STAGE - FRAME) / 2,
                width: FRAME,
                height: FRAME,
                alignItems: "center",
                justifyContent: "center",
              },
              frame,
            ]}
          >
            <Corner at="tl" color={accent} />
            <Corner at="tr" color={accent} />
            <Corner at="bl" color={accent} />
            <Corner at="br" color={accent} />
            {failed ? (
              <CircleAlert color={theme.danger} size={44} strokeWidth={1.75} />
            ) : (
              <ScanLine run={moving && !waiting} color={accent} />
            )}
          </Animated.View>
        </View>

        <View
          style={{ height: 176, width: "100%", marginTop: 20 }}
          accessible
          accessibilityLiveRegion="polite"
          accessibilityLabel={[
            step.label,
            `Step ${index + 1} of ${total}`,
            stateLabel[step.state],
            step.detail,
          ]
            .filter(Boolean)
            .join(". ")}
        >
          <Animated.View
            key={step.id}
            entering={enter}
            exiting={leave}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              alignItems: "center",
              gap: 10,
            }}
          >
            <Text
              className="font-sans text-xs uppercase"
              style={{ letterSpacing: 2.4, color: failed ? theme.danger : theme.label }}
            >
              {position} · {stateLabel[step.state]}
            </Text>
            <Text
              className="text-center font-display text-4xl text-foreground"
              style={{ letterSpacing: -0.8 }}
            >
              {step.label}
            </Text>
            {step.detail ? (
              <Text className="text-center font-sans text-base leading-6 text-muted">
                {step.detail}
              </Text>
            ) : null}
          </Animated.View>
        </View>

        {children ? (
          <View style={{ width: "100%", maxWidth: 360, marginTop: 8 }}>{children}</View>
        ) : null}
      </View>
      {footnote ? (
        <Text
          className="absolute text-center font-sans text-sm text-muted"
          style={{ left: 28, right: 28, bottom: insets.bottom + 20 }}
        >
          {footnote}
        </Text>
      ) : null}
    </View>
  );
}

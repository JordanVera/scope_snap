import { Check, CircleAlert, Scan } from "lucide-react-native";
import { useEffect } from "react";
import { Text, View } from "react-native";
import Animated, {
  cancelAnimation,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useFieldTheme } from "./theme";

export type RailStep = {
  id: string;
  label: string;
  detail?: string;
  state: "done" | "active" | "waiting" | "upcoming" | "failed";
};

const status = {
  active: "In progress",
  waiting: "Waiting",
  failed: "Failed",
  done: "Done",
  upcoming: "Upcoming",
};

function Viewfinder({ animate }: { animate: boolean }) {
  const theme = useFieldTheme();
  const reduced = useReducedMotion();
  const y = useSharedValue(0);
  useEffect(() => {
    if (!animate || reduced) return;
    y.value = -4;
    y.value = withRepeat(
      withTiming(4, { duration: 650 }),
      -1,
      true,
      undefined,
      ReduceMotion.System,
    );
    return () => {
      cancelAnimation(y);
      y.value = 0;
    };
  }, [animate, reduced, y]);
  const tick = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return (
    <View className="size-6 items-center justify-center">
      <Scan color={theme.action} size={24} />
      <Animated.View
        className="absolute h-0.5 w-3 rounded-full bg-primary"
        style={tick}
      />
    </View>
  );
}

export function StepRail({ steps }: { steps: readonly RailStep[] }) {
  const theme = useFieldTheme();
  return (
    <View>
      {steps.map(({ id, state, label, detail }, index) => {
        const current = state === "active" || state === "waiting";
        return (
          <View
            key={id}
            className="min-h-9 flex-row gap-3"
            accessible
            accessibilityLabel={[label, status[state], detail].filter(Boolean).join(". ")}
            accessibilityLiveRegion={current || state === "failed" ? "polite" : "none"}
          >
            <View className="w-6 items-center">
              <View className="size-6 items-center justify-center">
                {current ? (
                  <Viewfinder animate={state === "active"} />
                ) : state === "done" ? (
                  <Check color={theme.teal} size={19} strokeWidth={2.5} />
                ) : state === "failed" ? (
                  <CircleAlert color={theme.danger} size={20} />
                ) : (
                  <View className="size-2.5 rounded-full border border-muted" />
                )}
              </View>
              {index < steps.length - 1 ? (
                <View className="w-px flex-1 bg-border" />
              ) : null}
            </View>
            <View className="flex-1 gap-1 pb-3">
              <View className="flex-row flex-wrap items-center justify-between gap-x-2">
                <Text
                  className={
                    current
                      ? "font-display text-lg text-label"
                      : "font-sans text-base text-foreground"
                  }
                >
                  {label}
                </Text>
                <Text
                  className={
                    state === "failed"
                      ? "font-sans text-sm text-danger"
                      : "font-sans text-sm text-muted"
                  }
                >
                  {status[state]}
                </Text>
              </View>
              {detail ? (
                <Text className="font-sans text-sm leading-5 text-muted">{detail}</Text>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

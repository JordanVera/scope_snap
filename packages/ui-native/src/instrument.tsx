import { ChevronRight, CircleAlert, MoreVertical, X } from "lucide-react-native";
import { useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  SlideInDown,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button as ReusableButton } from "./reusables/button";
import { Input } from "./reusables/input";
import { Label } from "./reusables/label";
import { Skeleton } from "./reusables/skeleton";
import { Tabs, TabsList, TabsTrigger } from "./reusables/tabs";
import { Textarea } from "./reusables/textarea";
import {
  chromeBottomInset,
  chromeTopInset,
  TopBar,
  useChrome,
} from "./chrome";
import { GlassSurface } from "./glass";
import { Atmosphere, useFieldTheme } from "./theme";

type Tone =
  | "neutral"
  | "success"
  | "warning"
  | "danger"
  | "recording"
  | "suggested"
  | "synced"
  | "offline";
type ButtonVariant =
  "primary" | "secondary" | "ghost" | "danger" | "recording" | "icon" | "camera";

const buttonStyles: Record<ButtonVariant, string> = {
  primary: "min-h-14 rounded-lg bg-primary px-5 active:bg-primary-hover",
  secondary: "min-h-12 rounded-lg bg-transparent px-4",
  ghost: "min-h-12 rounded-lg bg-transparent px-4",
  danger: "min-h-12 rounded-lg bg-destructive px-4",
  recording: "min-h-14 rounded-lg bg-recording px-5",
  icon: "min-h-12 min-w-12 rounded-full bg-transparent p-2",
  camera: "min-h-12 min-w-12 rounded-full bg-transparent px-3",
};
const glassButtons = new Set<ButtonVariant>(["secondary", "ghost", "icon", "camera"]);
const buttonInk: Record<ButtonVariant, string> = {
  primary: "font-sans text-base text-primary-foreground",
  secondary: "font-sans text-base text-foreground",
  ghost: "font-sans text-base text-foreground",
  danger: "font-sans text-base text-destructive-foreground",
  recording: "font-sans text-base text-on-recording",
  icon: "font-sans text-base text-foreground",
  camera: "font-sans text-sm text-white",
};

export function Button({
  label,
  onPress,
  disabled = false,
  busy = false,
  variant = "primary",
  icon,
  iconOnly = false,
}: {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  busy?: boolean;
  variant?: ButtonVariant;
  icon?: ReactNode;
  iconOnly?: boolean;
}) {
  const theme = useFieldTheme();
  const scale = useSharedValue(1);
  const transition = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const setPressed = (pressed: boolean) => {
    scale.value = withTiming(pressed ? 0.97 : 1, {
      duration: 105,
      reduceMotion: ReduceMotion.System,
    });
  };
  const glow =
    variant === "primary"
      ? theme.action
      : variant === "recording"
        ? theme.live
        : undefined;
  const blocked = disabled || busy || !onPress;
  const glass = glassButtons.has(variant);
  const radius = variant === "icon" || variant === "camera" ? 999 : 16;
  return (
    <Animated.View
      className="rounded-lg"
      style={[
        transition,
        glow && !blocked
          ? {
              backgroundColor: glow,
              shadowColor: glow,
              shadowRadius: 13,
              shadowOpacity: 0.32,
              shadowOffset: { width: 0, height: 3 },
              elevation: 3,
            }
          : null,
      ]}
    >
      {glass ? (
        <GlassSurface
          radius={radius}
          interactive
          pointerEvents="none"
          glassStyle={variant === "camera" ? "clear" : "regular"}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <ReusableButton
        accessibilityLabel={label}
        accessibilityState={{ disabled: blocked, busy }}
        disabled={blocked}
        onPress={onPress}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        className={buttonStyles[variant]}
        size={null}
        variant={null}
      >
        {busy ? (
          <ActivityIndicator
            color={
              variant === "primary"
                ? theme.onAction
                : variant === "recording"
                  ? theme.onLive
                  : theme.muted
            }
          />
        ) : (
          icon
        )}
        {!iconOnly ? (
          <Text
            style={{ fontFamily: "Inter_700Bold", flexShrink: 1, textAlign: "center" }}
            className={buttonInk[variant]}
          >
            {label}
          </Text>
        ) : null}
      </ReusableButton>
    </Animated.View>
  );
}

export function IconButton({
  label,
  onPress,
  icon,
  variant = "icon",
  disabled,
}: {
  label: string;
  onPress: () => void;
  icon: ReactNode;
  variant?: "icon" | "camera";
  disabled?: boolean;
}) {
  return (
    <Button
      label={label}
      onPress={onPress}
      icon={icon}
      iconOnly
      variant={variant}
      disabled={disabled}
    />
  );
}

export function TextField({
  label,
  helper,
  error,
  multiline,
  onFocus,
  onBlur,
  trailing,
  ...props
}: TextInputProps & {
  label: string;
  helper?: string;
  error?: string;
  trailing?: ReactNode;
}) {
  const theme = useFieldTheme();
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  const Control = multiline ? Textarea : Input;
  const focus = () => input.current?.focus();
  return (
    <View className="gap-2">
      <Label className="font-sans text-sm text-foreground" onPress={focus}>
        {label}
      </Label>
      <Pressable
        onPressIn={() => {
          if (!input.current?.isFocused()) focus();
        }}
        className={
          error
            ? "min-h-12 flex-row items-stretch rounded-md border border-danger bg-surface"
            : focused
              ? "min-h-12 flex-row items-stretch rounded-md border border-primary bg-surface"
              : "min-h-12 flex-row items-stretch rounded-md border border-border bg-surface"
        }
        style={
          focused
            ? {
                shadowColor: theme.action,
                shadowRadius: 8,
                shadowOpacity: 0.32,
                shadowOffset: { width: 0, height: 0 },
                elevation: 2,
              }
            : undefined
        }
      >
        <Control
          {...props}
          ref={input}
          multiline={multiline}
          accessibilityLabel={props.accessibilityLabel ?? label}
          placeholderTextColor={theme.muted}
          selectionColor={theme.action}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          className={
            multiline
              ? "min-h-28 flex-1 self-stretch border-0 bg-transparent px-4 py-3 font-sans text-base text-foreground"
              : "min-h-12 flex-1 self-stretch border-0 bg-transparent px-4 py-2 font-sans text-base text-foreground"
          }
          style={[
            {
              alignSelf: "stretch",
              minHeight: multiline ? 112 : 48,
              textAlignVertical: multiline ? "top" : "center",
            },
            props.style,
          ]}
        />
        {trailing}
      </Pressable>
      {error ? (
        <Text accessibilityLiveRegion="polite" className="font-sans text-sm text-danger">
          {error}
        </Text>
      ) : helper ? (
        <Text className="font-sans text-sm text-muted">{helper}</Text>
      ) : null}
    </View>
  );
}

export function TextArea(props: Parameters<typeof TextField>[0]) {
  return <TextField {...props} multiline />;
}

export function Card({
  children,
  selected = false,
}: {
  children: ReactNode;
  selected?: boolean;
}) {
  const theme = useFieldTheme();
  return (
    <GlassSurface
      radius={22}
      padded
      style={{
        borderColor: selected ? theme.action : undefined,
        shadowColor: selected ? theme.action : "#000000",
        shadowOpacity: selected ? 0.28 : 0.13,
        shadowRadius: selected ? 12 : 7,
        shadowOffset: { width: 0, height: 3 },
        elevation: selected ? 4 : 2,
      }}
    >
      {children}
    </GlassSurface>
  );
}

export function ListRow({
  title,
  detail,
  leading,
  trailing,
  onPress,
  selected,
  disabled = false,
}: {
  title: string;
  detail?: string | null;
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  selected?: boolean;
  disabled?: boolean;
}) {
  const theme = useFieldTheme();
  const contents = (
    <>
      {leading}
      <View className="flex-1 gap-1">
        <Text
          className="font-sans text-base text-foreground"
          style={{ fontFamily: "Inter_600SemiBold" }}
        >
          {title}
        </Text>
        {detail ? <Text className="font-sans text-sm text-muted">{detail}</Text> : null}
      </View>
      {trailing ??
        (onPress && selected === undefined ? (
          <ChevronRight color={theme.muted} size={19} />
        ) : null)}
    </>
  );
  const row = (
    <GlassSurface
      radius={16}
      interactive={!!onPress}
      style={{
        minHeight: 48,
        borderColor: selected ? theme.action : undefined,
        paddingHorizontal: 12,
        paddingVertical: 8,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
      }}
    >
      {contents}
    </GlassSurface>
  );
  return onPress ? (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      disabled={disabled}
      accessibilityState={{ selected, disabled }}
    >
      {row}
    </Pressable>
  ) : (
    row
  );
}

export function SectionHeader({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <View className="flex-1 gap-1">
        <Text accessibilityRole="header" className="font-display text-xl text-foreground">
          {title}
        </Text>
        {detail ? <Text className="font-sans text-sm text-muted">{detail}</Text> : null}
      </View>
      {action}
    </View>
  );
}

const chipInk: Record<Tone, string> = {
  neutral: "font-sans text-sm text-foreground",
  success: "font-sans text-sm text-success",
  warning: "font-sans text-sm text-warning",
  danger: "font-sans text-sm text-danger",
  recording: "font-sans text-sm text-recording",
  suggested: "font-sans text-sm text-suggested",
  synced: "font-sans text-sm text-synced",
  offline: "font-sans text-sm text-offline",
};

export function Chip({ label, tone = "neutral" }: { label: string; tone?: Tone }) {
  return (
    <GlassSurface radius={999} style={{ alignSelf: "flex-start", minHeight: 28 }}>
      <View className="px-3 py-1">
        <Text className={chipInk[tone]}>{label}</Text>
      </View>
    </GlassSurface>
  );
}

export function Banner({
  title,
  detail,
  tone = "neutral",
  action,
}: {
  title: string;
  detail?: string;
  tone?: Tone;
  action?: ReactNode;
}) {
  const theme = useFieldTheme();
  return (
    <GlassSurface radius={16} padded>
      <View className="gap-2" accessibilityLiveRegion="polite">
        <View className="flex-row items-center gap-2">
          <CircleAlert color={theme.muted} size={17} />
          <Text className={chipInk[tone]} style={{ flex: 1, fontFamily: "Inter_700Bold" }}>
            {title}
          </Text>
        </View>
        {detail ? (
          <Text className="font-sans text-sm leading-5 text-foreground">{detail}</Text>
        ) : null}
        {action}
      </View>
    </GlassSurface>
  );
}

export function EmptyState({
  title,
  detail,
  action,
  icon,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <Card>
      {icon}
      <SectionHeader title={title} detail={detail} />
      {action}
    </Card>
  );
}

export function LoadingState({ label = "Loading" }: { label?: string }) {
  return (
    <View
      accessible
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
      className="gap-3"
    >
      <Skeleton className="h-6 w-40 bg-surface-2" />
      <Skeleton className="h-24 w-full rounded-lg bg-surface-2" />
      <Skeleton className="h-16 w-full rounded-lg bg-surface-2" />
    </View>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: string }[];
}) {
  return (
    <GlassSurface radius={16}>
    <Tabs
      value={value}
      onValueChange={(next) => {
        const option = options.find((item) => item.value === next);
        if (option) onChange(option.value);
      }}
    >
      <TabsList className="min-h-14 flex-row flex-wrap rounded-lg bg-transparent p-1">
        {options.map((option) => (
          <TabsTrigger
            key={option.value}
            value={option.value}
            accessibilityState={{ selected: option.value === value }}
            className={
              option.value === value
                ? "min-h-12 flex-1 rounded-md bg-primary px-2 py-2"
                : "min-h-12 flex-1 rounded-md bg-transparent px-2 py-2"
            }
          >
            <Text
              className={
                option.value === value
                  ? "text-center font-sans text-sm text-primary-foreground"
                  : "text-center font-sans text-sm text-foreground"
              }
            >
              {option.label}
            </Text>
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
    </GlassSurface>
  );
}

export function Sheet({
  title,
  detail,
  onClose,
  children,
  footer,
}: {
  title: string;
  detail?: string;
  onClose: () => void;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const theme = useFieldTheme();
  return (
    <Modal
      transparent
      animationType="none"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View className="flex-1 justify-end bg-black/70">
        <Pressable
          accessible={false}
          onPress={onClose}
          style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }}
        />
        <Animated.View
          accessibilityViewIsModal
          entering={SlideInDown.duration(240)
            .easing(Easing.out(Easing.cubic))
            .reduceMotion(ReduceMotion.System)}
          className="max-h-[92%] w-full self-center"
          style={{ maxWidth: 680 }}
        >
          <GlassSurface
            radius={28}
            style={{
              paddingTop: 16,
              paddingBottom: Math.max(insets.bottom, 16),
              paddingLeft: insets.left + 18,
              paddingRight: insets.right + 18,
            }}
          >
            <SectionHeader
              title={title}
              detail={detail}
              action={
                <IconButton
                  label="Close sheet"
                  onPress={onClose}
                  icon={<X color={theme.ink} size={22} />}
                />
              }
            />
            {children ? (
              <ScrollView
                automaticallyAdjustKeyboardInsets
                keyboardDismissMode="interactive"
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ gap: 12, paddingVertical: 14 }}
              >
                {children}
              </ScrollView>
            ) : null}
            {footer ? <View className="gap-2 pt-2">{footer}</View> : null}
          </GlassSurface>
        </Animated.View>
      </View>
    </Modal>
  );
}

export function OverflowMenu({
  label,
  actions,
  disabled,
}: {
  label: string;
  disabled?: boolean;
  actions: { label: string; onPress: () => void; tone?: "danger" }[];
}) {
  const [open, setOpen] = useState(false);
  const theme = useFieldTheme();
  const insets = useSafeAreaInsets();
  return (
    <>
      <IconButton
        label={label}
        disabled={disabled}
        icon={<MoreVertical color={theme.ink} size={22} />}
        onPress={() => setOpen(true)}
      />
      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss menu"
          className="flex-1 justify-end bg-black/40"
          onPress={() => setOpen(false)}
          style={{ paddingBottom: Math.max(insets.bottom, 16), paddingHorizontal: 16 }}
        >
          <Pressable onPress={() => undefined}>
            <GlassSurface radius={22} style={{ padding: 8 }}>
              {actions.map((action) => (
                <Pressable
                  key={action.label}
                  accessibilityRole="button"
                  accessibilityLabel={action.label}
                  className="min-h-12 justify-center rounded-lg px-4"
                  onPress={() => {
                    setOpen(false);
                    action.onPress();
                  }}
                >
                  <Text
                    className={
                      action.tone === "danger"
                        ? "font-sans text-base text-destructive"
                        : "font-sans text-base text-foreground"
                    }
                  >
                    {action.label}
                  </Text>
                </Pressable>
              ))}
            </GlassSurface>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

export function ConfirmDialog({
  title,
  detail,
  label,
  onConfirm,
  onClose,
}: {
  title: string;
  detail: string;
  label: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet
      title={title}
      detail={detail}
      onClose={onClose}
      footer={
        <>
          <Button label={label} variant="danger" onPress={onConfirm} />
          <Button label="Cancel" variant="ghost" onPress={onClose} />
        </>
      }
    />
  );
}

export function Screen({
  title,
  subtitle,
  eyebrow,
  header,
  action,
  onBack,
  children,
  footer,
  scroll,
  safeBottom,
}: {
  title?: string;
  subtitle?: string;
  eyebrow?: string;
  header?: ReactNode;
  action?: ReactNode;
  onBack?: () => void;
  children?: ReactNode;
  footer?: ReactNode;
  scroll?: boolean;
  safeBottom?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const chrome = useChrome();
  const sides = { paddingLeft: insets.left + 18, paddingRight: insets.right + 18 };
  const showTopBar = Boolean(title || onBack || action || chrome.trailing);
  const topPad = showTopBar ? chromeTopInset(insets.top) : insets.top + 10;
  const bottomPad = chromeBottomInset(
    safeBottom || chrome.overlayTabBar ? insets.bottom : 0,
    chrome.overlayTabBar,
  );
  const heading =
    header || eyebrow || subtitle ? (
      <View className="w-full max-w-[680px] self-center gap-2">
        {header}
        {eyebrow ? (
          <Text className="font-sans text-xs uppercase tracking-widest text-label">
            {eyebrow}
          </Text>
        ) : null}
        {subtitle ? (
          <Text className="font-sans text-base leading-6 text-muted">{subtitle}</Text>
        ) : null}
      </View>
    ) : null;
  const body = (
    <View className="w-full max-w-[680px] self-center gap-4">
      {heading}
      {children}
    </View>
  );
  return (
    <View className="flex-1 bg-background">
      <Atmosphere grid={!!eyebrow} />
      {scroll ? (
        <ScrollView
          className="flex-1"
          automaticallyAdjustKeyboardInsets
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            ...sides,
            paddingTop: topPad,
            paddingBottom: footer ? 18 : bottomPad,
          }}
        >
          {body}
        </ScrollView>
      ) : (
        <View
          className="flex-1"
          style={{ ...sides, paddingTop: topPad, paddingBottom: !footer ? bottomPad : 0 }}
        >
          {body}
        </View>
      )}
      {footer ? (
        <View
          style={{
            ...sides,
            paddingBottom: chrome.overlayTabBar
              ? chromeBottomInset(insets.bottom, true)
              : (safeBottom ? insets.bottom : 0) + 12,
          }}
        >
          <GlassSurface
            radius={22}
            style={{ width: "100%", maxWidth: 680, alignSelf: "center", padding: 12 }}
          >
            <View className="gap-2">{footer}</View>
          </GlassSurface>
        </View>
      ) : null}
      {showTopBar ? <TopBar title={title} onBack={onBack} action={action} /> : null}
    </View>
  );
}

export function MoneyText({
  amount,
  currency,
  emphasis = false,
  compact = false,
}: {
  amount: string;
  currency?: string;
  emphasis?: boolean;
  compact?: boolean;
}) {
  return (
    <Text
      className={
        emphasis
          ? "font-sans text-2xl text-foreground"
          : compact
            ? "font-sans text-xs text-foreground"
            : "font-sans text-base text-foreground"
      }
      style={{ fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"] }}
    >
      {currency ? `${currency} ` : ""}
      {amount}
    </Text>
  );
}

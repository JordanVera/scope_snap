import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export function Screen({
  children,
  title,
  subtitle,
  header,
  safeBottom = false,
}: {
  children?: ReactNode;
  title?: string;
  subtitle?: string;
  header?: ReactNode;
  safeBottom?: boolean;
}) {
  const insets = useSafeAreaInsets();

  return (
    <View
      className="flex-1 bg-background"
      style={{
        paddingTop: insets.top + 16,
        paddingBottom: safeBottom ? insets.bottom + 16 : 16,
        paddingLeft: insets.left + 20,
        paddingRight: insets.right + 20,
      }}
    >
      {header}
      {title ? (
        <Text accessibilityRole="header" className="font-display text-3xl tracking-tight text-foreground">
          {title}
        </Text>
      ) : null}
      {subtitle ? <Text className="mt-2 font-sans text-base text-muted">{subtitle}</Text> : null}
      <View className="mt-8 gap-4">{children}</View>
    </View>
  );
}

export function Button({ label, onPress }: { label: string; onPress?: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="min-h-12 items-center justify-center rounded-md bg-primary px-5 active:bg-primary-hover"
    >
      <Text className="font-sans text-base text-primary-foreground">{label}</Text>
    </Pressable>
  );
}

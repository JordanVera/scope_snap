import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

export function Screen({
  children,
  title,
  subtitle,
}: {
  children?: ReactNode;
  title: string;
  subtitle?: string;
}) {
  return (
    <View className="flex-1 bg-background px-5 pt-16">
      <Text className="font-sans text-3xl text-foreground">{title}</Text>
      {subtitle ? (
        <Text className="mt-2 font-sans text-base text-muted">{subtitle}</Text>
      ) : null}
      <View className="mt-8 gap-4">{children}</View>
    </View>
  );
}

export function Button({ label, onPress }: { label: string; onPress?: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="min-h-12 items-center justify-center rounded-md bg-primary px-5"
    >
      <Text className="font-sans text-base text-primary-foreground">{label}</Text>
    </Pressable>
  );
}

import type { ReactNode } from "react";
import { palette } from "@scopesnap/design-tokens";
import { Pressable, ScrollView, Text, TextInput, useColorScheme, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export function Screen({
  children,
  title,
  subtitle,
  header,
  safeBottom = false,
  scroll = false,
}: {
  children?: ReactNode;
  title?: string;
  subtitle?: string;
  header?: ReactNode;
  safeBottom?: boolean;
  scroll?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const padding = {
    paddingTop: insets.top + 16,
    paddingBottom: (safeBottom ? insets.bottom : 0) + 16,
    paddingLeft: insets.left + 20,
    paddingRight: insets.right + 20,
  };
  const body = (
    <>
      {header}
      {title ? (
        <Text accessibilityRole="header" className="font-display text-3xl tracking-tight text-foreground">
          {title}
        </Text>
      ) : null}
      {subtitle ? <Text className="mt-2 font-sans text-base text-muted">{subtitle}</Text> : null}
      <View className="mt-8 gap-4">{children}</View>
    </>
  );

  if (scroll) {
    return (
      <ScrollView
        className="flex-1 bg-background"
        contentContainerStyle={padding}
        keyboardShouldPersistTaps="handled"
      >
        {body}
      </ScrollView>
    );
  }

  return (
    <View className="flex-1 bg-background" style={padding}>
      {body}
    </View>
  );
}

export function Button({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className="min-h-12 items-center justify-center rounded-md bg-primary px-5 active:bg-primary-hover disabled:opacity-50"
    >
      <Text className="font-sans text-base text-primary-foreground">{label}</Text>
    </Pressable>
  );
}

export function TextField({
  label,
  value,
  onChangeText,
  placeholder,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
}) {
  const scheme = useColorScheme();
  const placeholderColor = scheme === "light" ? palette.light.muted : palette.muted;

  return (
    <View className="gap-2">
      <Text className="font-sans text-sm text-muted">{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={placeholderColor}
        className="min-h-12 rounded-md border border-border bg-surface px-3 font-sans text-base text-foreground"
      />
    </View>
  );
}

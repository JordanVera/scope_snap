import { useUser } from "@clerk/expo";
import { GlassSurface, ListRow, useFieldTheme } from "@scopesnap/ui-native";
import { Image } from "expo-image";
import { router } from "expo-router";
import { Settings } from "lucide-react-native";
import { useState } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

function initials(name: string | null | undefined) {
  const parts = name?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (parts.length === 0) return "S";
  if (parts.length === 1) return parts[0]!.slice(0, 1).toUpperCase();
  return `${parts[0]!.slice(0, 1)}${parts[1]!.slice(0, 1)}`.toUpperCase();
}

export function AccountButton() {
  const { user } = useUser();
  const theme = useFieldTheme();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const photo = user?.imageUrl;
  const label = user?.fullName || "Account";

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Account"
        onPress={() => setOpen(true)}
        className="min-h-12 min-w-12 items-center justify-center"
      >
        <View
          className="h-10 w-10 items-center justify-center overflow-hidden rounded-full"
          style={{
            borderWidth: 1,
            borderColor: theme.light ? "rgba(28, 25, 23, 0.12)" : "rgba(245, 240, 234, 0.2)",
          }}
        >
          {photo ? (
            <Image
              source={{ uri: photo }}
              style={{ width: 40, height: 40 }}
              accessibilityIgnoresInvertColors
            />
          ) : (
            <Text
              className="font-sans text-sm text-foreground"
              style={{ fontFamily: "Inter_700Bold" }}
            >
              {initials(user?.fullName)}
            </Text>
          )}
        </View>
      </Pressable>
      {open ? (
        <Modal
          transparent
          animationType="fade"
          onRequestClose={() => setOpen(false)}
          statusBarTranslucent
        >
          <Pressable
            accessible={false}
            onPress={() => setOpen(false)}
            style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.28)" }}
          >
            <View
              pointerEvents="box-none"
              style={{
                paddingTop: insets.top + 72,
                paddingRight: insets.right + 14,
                paddingLeft: insets.left + 14,
                alignItems: "flex-end",
              }}
            >
              <Pressable onPress={() => undefined} style={{ width: 240 }}>
                <GlassSurface radius={22} style={{ padding: 10, gap: 8 }}>
                  <Text className="px-2 pt-1 font-sans text-sm text-muted">{label}</Text>
                  <ListRow
                    title="Settings"
                    leading={<Settings color={theme.ink} size={18} />}
                    onPress={() => {
                      setOpen(false);
                      router.push("/settings");
                    }}
                  />
                </GlassSurface>
              </Pressable>
            </View>
          </Pressable>
        </Modal>
      ) : null}
    </>
  );
}

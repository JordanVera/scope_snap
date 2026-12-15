import "../global.css";
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from "@expo-google-fonts/inter";
import {
  Sora_400Regular,
  Sora_500Medium,
  Sora_600SemiBold,
  Sora_700Bold,
} from "@expo-google-fonts/sora";
import { ClerkProvider, useAuth } from "@clerk/expo";
import { tokenCache } from "@clerk/expo/token-cache";
import { palette } from "@scopesnap/design-tokens";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useEffect } from "react";
import { AppState, Text, useColorScheme } from "react-native";
import { runSync } from "@/capture/sync-engine";
import { BrandStage } from "@/components/brand-stage";
import { useCompanyClient } from "@/lib/use-company-client";

SplashScreen.preventAutoHideAsync().catch(() => undefined);

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter: Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Sora: Sora_600SemiBold,
    Sora_400Regular,
    Sora_500Medium,
    Sora_700Bold,
  });
  const scheme = useColorScheme();

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  const backgroundColor =
    scheme === "light" ? palette.light.background : palette.background;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor }}>
      <StatusBar style={scheme === "light" ? "dark" : "light"} />
      {publishableKey ? (
        <ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache}>
          <AuthenticatedStack backgroundColor={backgroundColor} />
        </ClerkProvider>
      ) : (
        <BrandStage heading="Sign-in unavailable">
          <Text className="font-sans text-base text-muted">
            Clerk is not configured. Set EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY before signing
            in. Protected API calls stay rejected.
          </Text>
        </BrandStage>
      )}
    </GestureHandlerRootView>
  );
}

function AuthenticatedStack({ backgroundColor }: { backgroundColor: string }) {
  const { isLoaded, isSignedIn, orgId, getToken } = useAuth();
  const client = useCompanyClient();

  useEffect(() => {
    if (!isSignedIn || !orgId) {
      return;
    }
    const sync = () => {
      void runSync({
        client,
        getToken: () => getToken({ skipCache: true }),
        manual: false,
      });
    };
    sync();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        sync();
      }
    });
    return () => subscription.remove();
  }, [client, getToken, isSignedIn, orgId]);

  if (!isLoaded) {
    return <BrandStage />;
  }

  const signedIn = isSignedIn === true;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor },
      }}
    >
      <Stack.Protected guard={signedIn} redirectTo="/sign-in">
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="walkthrough/[walkthroughId]" />
        <Stack.Screen name="review/[walkthroughId]" />
        <Stack.Screen name="projects/new" />
        <Stack.Screen name="projects/[projectId]" />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn} redirectTo="/">
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}

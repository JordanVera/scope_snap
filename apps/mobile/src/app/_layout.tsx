import "@/polyfills/crypto";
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
import {
  Banner,
  ChromeProvider,
  FieldThemeProvider,
  useFieldTheme,
} from "@scopesnap/ui-native";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useEffect } from "react";
import { AppState } from "react-native";
import { isExpoGo } from "@/capture/runtime";
import { observeSync } from "@/capture/sync-feedback";
import { AccountButton } from "@/components/account-chrome";
import { BrandStage } from "@/components/brand-stage";
import { useCompanySession } from "@/lib/use-company-client";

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
  const theme = useFieldTheme();

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  const backgroundColor = theme.background;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor }}>
      <FieldThemeProvider>
        <StatusBar style={theme.light ? "dark" : "light"} />
        {publishableKey ? (
          <ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache}>
            <AuthenticatedStack backgroundColor={backgroundColor} />
          </ClerkProvider>
        ) : (
          <BrandStage heading="Sign-in unavailable">
            <Banner
              tone="warning"
              title="This install is not configured"
              detail="Sign-in needs a Clerk publishable key. Contact the person who set up this build."
            />
          </BrandStage>
        )}
      </FieldThemeProvider>
    </GestureHandlerRootView>
  );
}

function AuthenticatedStack({ backgroundColor }: { backgroundColor: string }) {
  const { isLoaded, isSignedIn, orgId, sessionId } = useAuth();
  const { client, getToken, isCurrentCompany } = useCompanySession();

  useEffect(() => {
    if (!isSignedIn || !orgId || !sessionId || isExpoGo()) {
      return;
    }
    const sync = () => {
      void observeSync(`${sessionId}:${orgId}`, async () => {
        const { runSync } = await import("@/capture/sync-engine");
        return runSync({
          client,
          getToken,
          clerkOrganizationId: orgId,
          isCurrentCompany,
          manual: false,
        });
      });
    };
    sync();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        sync();
      }
    });
    return () => subscription.remove();
  }, [client, getToken, isCurrentCompany, isSignedIn, orgId, sessionId]);

  if (!isLoaded) {
    return <BrandStage />;
  }

  const signedIn = isSignedIn === true;

  return (
    <ChromeProvider trailing={signedIn ? <AccountButton /> : undefined}>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor },
        }}
      >
        <Stack.Protected guard={signedIn} redirectTo="/sign-in">
          <Stack.Screen name="(tabs)" />
          <Stack.Screen
            name="walkthrough/[walkthroughId]"
            options={{ gestureEnabled: false }}
          />
          <Stack.Screen name="review/[walkthroughId]" />
          <Stack.Screen name="projects/new" />
          <Stack.Screen name="projects/[projectId]" />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn} redirectTo="/">
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
      </Stack>
    </ChromeProvider>
  );
}

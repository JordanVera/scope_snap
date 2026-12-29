import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ExpoConfig } from "expo/config";

const rootEnv = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.env");
if (fs.existsSync(rootEnv)) {
  for (const line of fs.readFileSync(rootEnv, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
      continue;
    }
    const separator = trimmed.indexOf("=");
    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim();
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

const config: ExpoConfig = {
  name: "ScopeSnap",
  slug: "scopesnap",
  scheme: "scopesnap",
  version: "0.0.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  ios: {
    supportsTablet: true,
    bundleIdentifier: process.env.IOS_BUNDLE_IDENTIFIER ?? "com.scopesnap.app",
  },
  android: {
    package: "com.scopesnap.app",
    adaptiveIcon: {
      foregroundImage: "./assets/android-icon-foreground.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
      backgroundColor: "#000000",
    },
  },
  web: {
    favicon: "./assets/favicon.png",
  },
  plugins: [
    "expo-router",
    "expo-web-browser",
    [
      "expo-image-picker",
      {
        photosPermission: "Choose photos and videos to include in your walkthrough.",
      },
    ],
    [
      "expo-splash-screen",
      {
        backgroundColor: "#000000",
        image: "./assets/splash-icon.png",
        imageWidth: 220,
        resizeMode: "contain",
      },
    ],
    [
      "expo-camera",
      {
        cameraPermission:
          "ScopeSnap uses the camera so a contractor can record a job walkthrough.",
        microphonePermission:
          "ScopeSnap uses the microphone so a contractor can narrate a job walkthrough.",
        recordAudioAndroid: true,
        barcodeScannerEnabled: false,
      },
    ],
    [
      "expo-audio",
      {
        microphonePermission:
          "ScopeSnap uses the microphone so a contractor can narrate a job walkthrough.",
        recordAudioAndroid: true,
        enableBackgroundRecording: false,
        enableBackgroundPlayback: false,
      },
    ],
    "expo-sqlite",
    "expo-video",
    [
      "expo-location",
      {
        locationWhenInUsePermission:
          "ScopeSnap uses your location to fill in the job address when you start a walkthrough.",
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3000",
  },
};

export default config;

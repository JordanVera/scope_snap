import { PortalHost } from "@rn-primitives/portal";
import { mobilePalette } from "@scopesnap/design-tokens/mobile";
import type { ReactNode } from "react";
import { StyleSheet, useColorScheme, View } from "react-native";
import {
  Defs,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
  Svg,
} from "react-native-svg";

export function useFieldTheme() {
  const light = useColorScheme() === "light";
  return { ...mobilePalette[light ? "light" : "dark"], light };
}

export function FieldThemeProvider({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <PortalHost />
    </>
  );
}

export function Atmosphere({ grid = false }: { grid?: boolean }) {
  const theme = useFieldTheme();
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { height: 330 }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width="100%" height="100%" viewBox="0 0 360 330" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id="wash" cx="92%" cy="6%" rx="86%" ry="75%">
            <Stop
              offset="0"
              stopColor={theme.indigo}
              stopOpacity={theme.light ? 0.19 : 0.31}
            />
            <Stop offset="1" stopColor={theme.indigo} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="spill" cx="4%" cy="10%" rx="62%" ry="84%">
            <Stop
              offset="0"
              stopColor={theme.teal}
              stopOpacity={theme.light ? 0.12 : 0.15}
            />
            <Stop offset="1" stopColor={theme.teal} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="360" height="330" fill="url(#wash)" />
        <Rect width="360" height="330" fill="url(#spill)" />
        {grid ? (
          <Path
            d="M24 0v180m32-180v180m32-180v180m32-180v180m32-180v180m32-180v180m32-180v180m32-180v180m32-180v180m32-180v180m32-180v180M0 24h360M0 56h360M0 88h360M0 120h360M0 152h360"
            stroke={theme.muted}
            opacity={0.16}
            strokeWidth={0.5}
          />
        ) : null}
      </Svg>
    </View>
  );
}

export function CameraScrim({ edge }: { edge: "top" | "bottom" }) {
  return (
    <Svg
      pointerEvents="none"
      width="100%"
      height={edge === "top" ? 205 : 225}
      style={edge === "top" ? styles.top : styles.bottom}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Defs>
        <LinearGradient
          id={`scrim-${edge}`}
          x1="0%"
          y1={edge === "top" ? "0%" : "100%"}
          x2="0%"
          y2={edge === "top" ? "100%" : "0%"}
        >
          <Stop offset="0" stopColor="#06101C" stopOpacity={0.99} />
          <Stop offset="0.62" stopColor="#06101C" stopOpacity={0.77} />
          <Stop offset="1" stopColor="#06101C" stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#scrim-${edge})`} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  top: { position: "absolute", left: 0, right: 0, top: 0 },
  bottom: { position: "absolute", left: 0, right: 0, bottom: 0 },
});

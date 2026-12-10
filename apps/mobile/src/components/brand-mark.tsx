import { mark, palette } from "@scopesnap/design-tokens";
import { Svg, Path } from "react-native-svg";

export function BrandMark() {
  return (
    <Svg
      accessibilityLabel="ScopeSnap"
      accessibilityRole="image"
      height={84}
      viewBox={mark.viewBox}
      width={75}
    >
      <Path d={mark.upper} fill={palette.primary} />
      <Path d={mark.lower} fill={palette.primary} />
      <Path d={mark.bracketStart} fill={palette.primary} />
      <Path d={mark.bracketEnd} fill={palette.primary} />
    </Svg>
  );
}

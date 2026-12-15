import { mark, palette } from "@scopesnap/design-tokens";
import { Svg, Path } from "react-native-svg";

export function BrandMark({
  size = 84,
  decorative = false,
}: {
  size?: number;
  decorative?: boolean;
}) {
  const height = Math.max(size, 24);
  const width = Math.round((height * 75) / 84);

  return (
    <Svg
      accessibilityElementsHidden={decorative}
      accessibilityLabel={decorative ? undefined : "ScopeSnap"}
      accessibilityRole={decorative ? undefined : "image"}
      height={height}
      importantForAccessibility={decorative ? "no-hide-descendants" : "yes"}
      viewBox={mark.viewBox}
      width={width}
    >
      <Path d={mark.upper} fill={palette.primary} />
      <Path d={mark.lower} fill={palette.primary} />
      <Path d={mark.bracketStart} fill={palette.primary} />
      <Path d={mark.bracketEnd} fill={palette.primary} />
    </Svg>
  );
}

import { mark } from "@scopesnap/design-tokens";
import { useFieldTheme } from "@scopesnap/ui-native";
import { Svg, Path } from "react-native-svg";

export function BrandMark({
  size = 84,
  decorative = false,
}: {
  size?: number;
  decorative?: boolean;
}) {
  const { action } = useFieldTheme();
  const height = Math.max(size, 24);
  const width = Math.round((height * 112) / 126);

  return (
    <Svg
      accessible={!decorative}
      accessibilityElementsHidden={decorative}
      accessibilityLabel={decorative ? undefined : "ScopeSnap"}
      accessibilityRole={decorative ? undefined : "image"}
      height={height}
      importantForAccessibility={decorative ? "no-hide-descendants" : "yes"}
      viewBox={mark.viewBox}
      width={width}
    >
      <Path d={mark.upper} fill={action} />
      <Path d={mark.lower} fill={action} />
      <Path d={mark.bracketStart} fill={action} />
      <Path d={mark.bracketEnd} fill={action} />
    </Svg>
  );
}

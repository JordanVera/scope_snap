# Design system

**Status:** Tokens are implemented in `packages/design-tokens` and used by the web shell and the mobile shell. Component libraries beyond that shell are not built. Aceternity is not installed. Marketing motion is not installed until the public site is designed for real.

## Character

Precision of a focused tool, not a generic dashboard. Dark first, with a real light theme. Tight radius. Borders instead of glow. Large primary actions. Short motion, and none when the OS asks for reduced motion.

## Color

| Token | Hex | Use |
| --- | --- | --- |
| Obsidian | `#080A0D` | App background, dark |
| Charcoal | `#12161C` | Raised surface |
| Graphite | `#222831` | Secondary surface |
| Border | `#303640` | Hairline |
| Electric | `#1677FF` | Primary action |
| Electric secondary | `#388CFF` | Hover and pressed |
| Frost | `#F5F7FA` | Light background and primary text on dark |
| Steel | `#9CA6B5` | Secondary text |
| Success | `#1F8A4C` | Confirmed, synced |
| Warning | `#C4841D` | Needs review |
| Danger | `#D92D20` | Destructive |
| Recording | `#E10600` | Live capture only |

Orange is not a brand accent. Do not introduce purple gradients, glass cards, or oversized rounding.

## Type

Geist for interface text. Geist Mono for money, quantities, and durations. Both are used under their published license (SIL Open Font License).

## Field UI

Touch targets stay at least 48 points. Safe areas include horizontal insets for resizable iOS windows. One primary action per capture state. Secondary actions go in a sheet. The capture screen is a camera surface, when that phase exists, not a stacked form.

## Money

Internal cost and margin render only for roles that hold `estimate:view_financials`. Field technicians do not receive those fields from the API. Customer proposals never include them.

## Themes

`dark` is the default. `light` remaps the same semantic tokens. Do not fork component colors outside the token file.

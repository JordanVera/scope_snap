# Design system

**Status:** Tokens are implemented in `packages/design-tokens` and used by the web shell and the mobile shell. Component libraries beyond that shell are not built. Aceternity is not installed. Marketing motion is not installed until the public site is designed for real.

## Character

Precision of a focused tool, not a generic dashboard. Dark first, with a real light theme. Tight radius. Borders instead of glow. Large primary actions. Short motion, and none when the OS asks for reduced motion.

## Color

Dark is the default. Light inverts the same roles: slate page, charcoal text, white cards, borders mixed from slate and charcoal. Electric blue does not change.

| Role | Dark | Use |
| --- | --- | --- |
| Background | `#07090C` | Page. Charcoal 950 |
| Surface | `#0D1117` | App surfaces. Charcoal 900 |
| Surface 2 | `#161C24` | Cards and panels. Charcoal 800 |
| Border | `#232836` | Dividers. Charcoal 700 |
| Foreground | `#E8EDF3` | Primary text. Slate 200 |
| Muted | `#A0A4A9` | Secondary text. 68% Slate 200 in Charcoal 950 |
| Primary | `#0A84FF` | Actions and the Snap wordmark |
| Primary hover | `#3D9EFF` | Lighter step of the same blue |
| Primary foreground | `#E8EDF3` | Text on primary |
| Success | `#1F8A4C` | Confirmed, synced |
| Warning | `#C4841D` | Needs review |
| Danger | `#D92D20` | Destructive |
| Recording | `#E10600` | Live capture only |

Light background is `#E8EDF3`, light text is `#07090C`, light cards are white, light borders are `#B6BBC0`, and light secondary text is `#4F5256`.

Do not introduce a second brand hue, orange, or purple gradients. Do not recolor recording.

## Type

Sora for headings (400, 500, 600, 700), tight tracking. Inter for body and UI, the same four weights. Money, quantities, and durations use Inter with tabular figures.

## Mark

The symbol is an electric-blue geometric S inside opposing viewfinder brackets. Scope uses the foreground color. Snap uses `#0A84FF`. Clear space around a lockup equals the height of the S. Do not draw the lockup smaller than 24px tall.

## Field UI

Touch targets stay at least 48 points. Safe areas include horizontal insets for resizable iOS windows. One primary action per capture state. Secondary actions go in a sheet. The capture screen is a camera surface, when that phase exists, not a stacked form.

## Money

Internal cost and margin render only for roles that hold `estimate:view_financials`. Field technicians do not receive those fields from the API. Customer proposals never include them.

## Themes

`dark` is the default. `light` remaps the same semantic tokens. Do not fork component colors outside the token file.

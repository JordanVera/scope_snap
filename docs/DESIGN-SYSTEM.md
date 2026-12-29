# ScopeSnap design system

The mobile app is a field instrument: make the current state readable outdoors, put the next action within thumb reach, and keep evidence and permissions honest. The ScopeSnap geometric S and viewfinder brackets remain the mark. “Scope” is foreground; “Snap” uses the label orange.

## Tokens and type

Mobile imports `@scopesnap/design-tokens/mobile.css` from its Uniwind entry. The dark theme uses a true-black background, warm charcoal surfaces, and `#E85D04` primary actions. The light theme uses warm paper panels, stone ink, `#E85D04` fills with dark ink, and a deeper `#C2410C` label for text and icons on light surfaces. The OS selects the theme. Use the `useFieldTheme` hook for platform APIs that need color values, not for colors already available as utilities. Keep CSS and imperative mobile roles aligned. The web continues to use `@scopesnap/design-tokens/theme.css`; mobile changes do not replace that contract.

Signed-in mobile chrome uses floating liquid-glass capsules: a top bar with the screen title and account avatar, and a bottom pill with Home, Capture, and Estimates. Settings opens from the avatar menu. Content scrolls under that chrome. iOS 26 uses native liquid glass; older iOS and Android use blur; Reduce Transparency uses an opaque ScopeSnap surface. Primary and recording actions stay solid.

Sora is for headings; Inter is for UI and body. Use tabular figures for amounts, quantities, and durations. Use the role-based radii (10, 16, 22, 28); let elevated panels, scrims and subtle shadow separate layers. Reserve glow for primary, active, selected, focused and recording states. Use orange for atmosphere, amber for attention, distinct success and synced tones, copper for suggested work, stone for offline, and red for live capture. Status always has a text label or an accessible equivalent. Check readability in both themes and on unpredictable camera backgrounds.

## Owned components

`@scopesnap/ui-native` is the public mobile kit. `src/reusables` contains locally owned React Native Reusables Uniwind sources. Generate additions from `apps/mobile` with `pnpm dlx @react-native-reusables/cli@latest add --styling-library uniwind --path ../../packages/ui-native/src/reusables <components>`; run the CLI doctor and review recommendations against the existing Expo/Uniwind setup. Adapt imports to the package and expose ScopeSnap variants through its public index. Keep complete utility strings and workspace `@source` coverage. Do not introduce NativeWind.

The CLI doctor also checks for standalone-template files and dependencies. This workspace keeps `cn` and kit dependencies in `ui-native`, imports its palette from `design-tokens`, and uses Tailwind 4 with `tw-animate-css`. Use the native bundle and kit typecheck to verify that arrangement; do not install the Tailwind 3 animation plugin for the doctor.

- Use `Screen`, `SectionHeader`, `Card`, and `ListRow` for layout; `Button` and `IconButton` for actions; `TextField` and `TextArea` for input; and `Segmented`, `Sheet`, and `ConfirmDialog` for selection and overlays. `Screen` places the title in the glass top bar. Use `GlassSurface`, `TopBar`, and `ChromeProvider` for shared glass chrome.
- Use `Chip`, `Banner`, `LoadingState` and `EmptyState` for state. Keep controls at least 48 points. Respect safe-area insets, dynamic text, keyboard, and reduced motion. The camera is full-bleed; its controls respect the safe area.
- Use `CaptureControls`, `LiveIndicator`, `CaptureTimelineRow`, `SyncChip`, `ConsentSheet`, `ScopeSuggestionCard`, and `CompanySwitcherRow` for field workflows. The app supplies actual state and callbacks; the kit does not run requests or determine permissions.
- Use `MoneyText` only with server-supplied customer-facing decimal strings. Render the string verbatim, optionally with its currency code. Never display internal cost or margin on the phone.

## Field behavior

One prominent action per capture state. A bookmark during video is queued with the segment; it is not a photo. Report a save only after the existing document-directory/SQLite commit. Use haptics as non-blocking feedback and keep reduced-motion states readable without animation.

Distinguish local evidence from server review, queued files from synced files, and sample or suggested work from approved scope. Explain what remains safe and what to do next. Never invent business metrics, pipeline results, or estimates.

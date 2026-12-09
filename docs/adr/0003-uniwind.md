# ADR 0003 — Free Uniwind on Expo SDK 58

**Status:** Accepted and implemented for the mobile shell.

## Decision

Style React Native with Uniwind 1.14 (MIT) and Tailwind CSS v4, on Expo SDK 58. Do not add Uniwind Pro.

## Why

Uniwind 1.14 supports React Native 0.81+ and Expo SDK 54 through the SDK 58 line, including Expo Go for styling. Pro adds a paid native engine that the shell does not need. SDK 58 matches current `@clerk/expo` 4.x (peer range Expo 54–58).

## Consequences

Class names must be complete literals. Shared tokens live in CSS imported by the app entry that Tailwind scans. Camera, microphone, and SQLite still need an EAS development build. Pro can be reconsidered only if UI-thread class animations become a requirement.

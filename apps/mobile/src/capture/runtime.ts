import Constants from "expo-constants";

/** Expo Go cannot load the camera, file, and SQLite modules this capture uses. */
export function isExpoGo(): boolean {
  return Constants.executionEnvironment === "storeClient";
}

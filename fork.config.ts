import type { ExpoConfig } from "expo/config";

/**
 * What makes this build ours rather than Streamyfin's: its name and its
 * identifiers, so that both can be installed side by side. Kept out of
 * app.json, which stays as upstream has it, for their updates to merge
 * without a conflict.
 */
export const FORK = {
  name: "Telly",
  applicationId: "uk.co.chrisdprojects.telly",
  appleTeamId: "8F77Y77FXW",
} as const;

export const applyFork = (config: Partial<ExpoConfig>): Partial<ExpoConfig> => {
  // Upstream's Firebase project answers its own package name only, and the
  // build fails on any other: push notifications need a project of our own,
  // given in GOOGLE_SERVICES_JSON.
  const { googleServicesFile, ...android } = config.android ?? {};
  // Their Expo project, which our builds have nothing to send to.
  const { eas: _eas, ...extra } = config.extra ?? {};
  const { owner: _owner, updates: _updates, ...rest } = config;
  return {
    ...rest,
    name: FORK.name,
    android: {
      ...android,
      package: FORK.applicationId,
      ...(process.env.GOOGLE_SERVICES_JSON ? { googleServicesFile } : {}),
    },
    ios: {
      ...config.ios,
      bundleIdentifier: FORK.applicationId,
      appleTeamId: FORK.appleTeamId,
      // TestFlight refuses a build number it has already had.
      ...(process.env.IOS_BUILD_NUMBER
        ? { buildNumber: process.env.IOS_BUILD_NUMBER }
        : {}),
    },
    extra,
  };
};

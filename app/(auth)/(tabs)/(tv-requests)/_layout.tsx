import { Stack } from "expo-router";
import {
  stackScreenOptions,
  tvTabIndexScreenOptions,
} from "@/components/stacks/NestedTabPageStack";

// The Requests tab of the TV bar (utils/tvTabs.ts). A title opens in the
// Search tab, where the TV's Seerr pages live.
export default function TVRequestsLayout() {
  return (
    <Stack screenOptions={stackScreenOptions}>
      <Stack.Screen name='index' options={tvTabIndexScreenOptions} />
    </Stack>
  );
}

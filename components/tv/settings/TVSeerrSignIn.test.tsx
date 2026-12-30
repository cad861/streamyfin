import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Provider } from "jotai";
import type { PropsWithChildren } from "react";
import { QueryWrapper } from "@/test-utils/queryWrapper";
import { stubReactNative } from "@/test-utils/reactNative";
import { apiAtom, userAtom } from "@/utils/atoms/api";
import { effectiveSettingsAtom } from "@/utils/atoms/settings";
import { signInWithQuickConnect } from "@/utils/seerrQuickConnect";
import { resolveServerUrl } from "@/utils/serverUrl/resolve";
import { store } from "@/utils/store";
import { TVSeerrSignIn } from "./TVSeerrSignIn";

// The network: finding the server, and Seerr and Jellyfin agreeing on a code.
jest.mock("@/utils/serverUrl/resolve", () => ({
  ...jest.requireActual("@/utils/serverUrl/resolve"),
  resolveServerUrl: jest.fn(),
}));
jest.mock("@/utils/seerrQuickConnect", () => ({
  ...jest.requireActual("@/utils/seerrQuickConnect"),
  signInWithQuickConnect: jest.fn(),
}));
jest.mock(
  "@/hooks/useAppRouter",
  () => jest.requireActual("@/test-utils/stubModules").appRouterModule,
);
jest.mock("expo-router", () =>
  jest.requireActual("@/test-utils/expoRouterModule"),
);

jest.mock(
  "@/providers/InactivityProvider",
  () => jest.requireActual("@/test-utils/stubModules").inactivityModule,
);
// The real one loads the native download module.
jest.mock("@/providers/JellyfinProvider", () => ({
  ...jest.requireActual("@/utils/atoms/api"),
}));

const SEERR = "http://192.168.1.10:5055";
// The app's own store, which the sign-in reads the account from.
const wrapper = ({ children }: PropsWithChildren) => (
  <Provider store={store}>
    <QueryWrapper>{children}</QueryWrapper>
  </Provider>
);
const connect = () =>
  act(async () => {
    fireEvent.press(screen.getByTestId("setting-seerr-connect"));
  });

beforeEach(() => {
  stubReactNative({ OS: "android", isTV: true });
  store.set(apiAtom, { basePath: "http://192.168.1.10:8096" } as never);
  store.set(userAtom, { Id: "user-1", Name: "sam" });
  jest
    .mocked(resolveServerUrl)
    .mockResolvedValue({ ok: true, url: SEERR } as never);
});

describe("Seerr's sign-in on the TV", () => {
  test("connects in one press, to the address it guessed", async () => {
    jest
      .mocked(signInWithQuickConnect)
      .mockResolvedValue({ id: 1, displayName: "Sam" } as never);
    await render(<TVSeerrSignIn />, { wrapper });
    expect(screen.getByText(SEERR)).toBeTruthy();

    await connect();

    expect(jest.mocked(resolveServerUrl).mock.calls[0][0]).toBe(SEERR);
    expect(store.get(effectiveSettingsAtom).seerrServerUrl).toBe(SEERR);
    expect(screen.getByText("Sam")).toBeTruthy();
    expect(screen.queryByTestId("setting-seerr-address")).toBeNull();

    // And lets go of it again.
    await connect();
    expect(store.get(effectiveSettingsAtom).seerrServerUrl).toBeFalsy();
    expect(screen.getByTestId("setting-seerr-address")).toBeTruthy();
  });

  // An empty password is a failed login on Jellyfin, which locks accounts.
  test("asks for the password only once Quick Connect did not do", async () => {
    jest.mocked(signInWithQuickConnect).mockResolvedValue(undefined);
    await render(<TVSeerrSignIn />, { wrapper });
    expect(screen.queryByTestId("setting-seerr-password")).toBeNull();

    await connect();

    expect(screen.getByTestId("setting-seerr-password")).toBeTruthy();
    expect(store.get(effectiveSettingsAtom).seerrServerUrl).toBeFalsy();
  });
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { Alert } from "react-native";
import { CopiesPage } from "./CopiesPage";

const SOURCE = { server: "radarr", serverId: 0, queueId: 12, movieId: 3 };
const TARGET = { server: { id: 0 }, seerrUrl: "", source: SOURCE };
const mockBack = jest.fn();
const mockFind = jest.fn();
const mockReplace = jest.fn();

jest.mock("@/hooks/useArrServers", () => ({
  useArrServers: () => ({
    servers: { radarr: [], sonarr: [] },
    targetOf: (source: unknown) => ({
      server: { id: 0 },
      seerrUrl: "",
      source,
    }),
  }),
}));
jest.mock("@/hooks/useAppRouter", () => ({
  __esModule: true,
  default: () => ({ back: mockBack }),
}));
jest.mock("expo-router", () => ({
  ...jest.requireActual("@/test-utils/expoRouterModule"),
  useLocalSearchParams: () => ({
    source: JSON.stringify({
      server: "radarr",
      serverId: 0,
      queueId: 12,
      movieId: 3,
    }),
  }),
}));
jest.mock("@/utils/seerr/arrQueue", () => ({
  findReleases: (...args: unknown[]) => mockFind(...args),
  replaceDownload: (...args: unknown[]) => mockReplace(...args),
}));

const COPY = {
  guid: "b",
  indexerId: 2,
  title: "A.Film.1080p.BluRay",
  size: 7 * 1024 ** 3,
  seeders: 98,
  quality: { quality: { name: "Bluray-1080p" } },
};

const show = () =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { queries: { gcTime: Number.POSITIVE_INFINITY } },
        })
      }
    >
      <CopiesPage />
    </QueryClientProvider>,
  );

describe("the copies of a download", () => {
  test("swaps it for the one chosen, once confirmed", async () => {
    mockFind.mockResolvedValue([COPY]);
    mockReplace.mockResolvedValue(undefined);
    const alert = jest
      .spyOn(Alert, "alert")
      .mockImplementation(() => undefined);
    const view = await show();
    await fireEvent.press(await screen.findByText("A.Film.1080p.BluRay"));
    expect(mockReplace).not.toHaveBeenCalled();

    const buttons = alert.mock.calls[0][2];
    buttons?.[1].onPress?.();
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockReplace).toHaveBeenCalledWith(TARGET, COPY);
    alert.mockRestore();
    await view.unmount();
  });

  test("says so when there is none", async () => {
    mockFind.mockResolvedValue([]);
    const view = await show();
    expect(await screen.findByText("requests.no_copies")).toBeTruthy();
    await view.unmount();
  });
});

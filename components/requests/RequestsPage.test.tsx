import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react-native";
import {
  type DownloadingItem,
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from "@/utils/seerr/types";
import { RequestsPage } from "./RequestsPage";
import { TVRequestsPage } from "./TVRequestsPage";

const ADMIN = 2;
const mockSeerr = {
  arrServers: jest.fn(),
  requests: jest.fn(),
  trackedMedia: jest.fn(),
  movieDetails: jest.fn(),
  tvDetails: jest.fn(),
  getRequest: jest.fn(),
  imageProxy: () => "https://image.example/poster.jpg",
  axios: { defaults: { baseURL: "https://seerr.example" } },
};
let mockConnected = true;
let mockPermissions = ADMIN;

jest.mock("@/hooks/useSeerr", () => ({
  Endpoints: {},
  useSeerr: () => ({
    seerrApi: mockConnected ? mockSeerr : undefined,
    seerrUser: { id: 1, permissions: mockPermissions },
    getTitle: (details?: { title?: string; name?: string }) =>
      details?.title ?? details?.name,
    getYear: () => 2026,
  }),
}));
jest.mock("@/hooks/useSeerrCanRequest", () => ({
  useSeerrCanRequest: () => [false],
}));
jest.mock(
  "@/hooks/useAppRouter",
  () => jest.requireActual("@/test-utils/stubModules").appRouterModule,
);
jest.mock("expo-router", () => ({
  ...jest.requireActual("@/test-utils/expoRouterModule"),
  useIsFocused: () => true,
  useSegments: () => ["(auth)", "(tabs)", "(more)", "requests"],
}));

const mockReadQueues = jest.fn();
// The network Radarr and Sonarr are on. Spec: utils/seerr/arrQueue.test.ts.
jest.mock("@/utils/seerr/arrQueue", () => ({
  readQueues: (...args: unknown[]) => mockReadQueues(...args),
}));

const download = (over: Partial<DownloadingItem>): DownloadingItem =>
  ({
    size: 1000,
    sizeLeft: 250,
    status: "downloading",
    downloadId: "A",
    ...over,
  }) as DownloadingItem;

const FILM = {
  mediaType: MediaType.MOVIE,
  tmdbId: 10,
  status: MediaStatus.PROCESSING,
  downloadStatus: [download({ status: "paused" })],
};
const WAITING = {
  id: 7,
  type: MediaType.TV,
  is4k: false,
  status: MediaRequestStatus.PENDING,
  requestedBy: { displayName: "Sam" },
  seasons: [],
  media: {
    mediaType: MediaType.TV,
    tmdbId: 20,
    status: MediaStatus.PENDING,
    downloadStatus: [],
  },
};

const show = (page: React.ReactElement) =>
  render(
    <QueryClientProvider
      client={
        // No garbage collection timer nor retry: either keeps Jest from exiting.
        new QueryClient({
          defaultOptions: {
            queries: { gcTime: Number.POSITIVE_INFINITY, retry: false },
          },
        })
      }
    >
      {page}
    </QueryClientProvider>,
  );

beforeEach(() => {
  mockConnected = true;
  mockPermissions = ADMIN;
  mockSeerr.arrServers.mockResolvedValue([]);
  mockReadQueues.mockResolvedValue(undefined);
  mockSeerr.requests.mockResolvedValue({ results: [WAITING] });
  mockSeerr.trackedMedia.mockImplementation(async (filter: string) => ({
    results: filter === "processing" ? [FILM] : [],
  }));
  mockSeerr.movieDetails.mockResolvedValue({ id: 10, title: "A film" });
  mockSeerr.tvDetails.mockResolvedValue({ id: 20, name: "A series" });
});

describe.each([
  ["phone", RequestsPage],
  ["TV", TVRequestsPage],
] as const)("the Requests page on a %s", (_name, Page) => {
  test("shows a download with its progress, and what is waited for", async () => {
    const view = await show(<Page />);
    expect(await screen.findByText(/A film/)).toBeTruthy();
    expect(screen.getByText("75%")).toBeTruthy();
    expect(screen.getByText("requests.state.paused")).toBeTruthy();
    expect(await screen.findByText(/A series/)).toBeTruthy();
    await view.unmount();
  });

  // Seerr reads ten entries of a queue: what came after was nowhere to be seen.
  test("shows what Radarr itself is fetching over Seerr's account of it", async () => {
    mockReadQueues.mockImplementation(async (type: string) =>
      type === "radarr"
        ? [
            {
              key: "movie-30",
              mediaType: MediaType.MOVIE,
              name: "The eleventh film",
              lines: [
                { id: "K", episodes: [], progress: 42, state: "downloading" },
              ],
            },
            {
              key: "movie-31",
              mediaType: MediaType.MOVIE,
              name: "A stuck film",
              lines: [
                {
                  id: "S",
                  episodes: [],
                  progress: 100,
                  state: "attention",
                  reason: "Not an upgrade",
                },
              ],
            },
          ]
        : undefined,
    );
    const view = await show(<Page />);
    expect(await screen.findByText(/The eleventh film/)).toBeTruthy();
    expect(screen.getByText("42%")).toBeTruthy();
    expect(screen.getByText("requests.stuck")).toBeTruthy();
    expect(screen.getByText("Not an upgrade")).toBeTruthy();
    expect(screen.queryByText(/A film/)).toBeNull();
    await view.unmount();
  });

  test("says what to do without Seerr, and asks nothing", async () => {
    mockConnected = false;
    const view = await show(<Page />);
    expect(screen.getByText("requests.not_connected")).toBeTruthy();
    expect(mockSeerr.requests).not.toHaveBeenCalled();
    await view.unmount();
  });

  test("says that nothing is on its way", async () => {
    mockSeerr.requests.mockResolvedValue({ results: [] });
    mockSeerr.trackedMedia.mockResolvedValue({ results: [] });
    const view = await show(<Page />);
    expect(await screen.findByText("requests.nothing")).toBeTruthy();
    await view.unmount();
  });
});

// Seerr refuses that list to a plain user, and the client takes a refused read
// for the end of the session: opening the page signed them out of Seerr.
test("does not ask a plain user's Seerr for everyone's titles", async () => {
  mockPermissions = 0;
  const view = await show(<RequestsPage />);
  expect(await screen.findByText(/A series/)).toBeTruthy();
  expect(mockSeerr.trackedMedia).not.toHaveBeenCalled();
  expect(mockSeerr.arrServers).not.toHaveBeenCalled();
  await view.unmount();
});

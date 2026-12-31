import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { Alert } from "react-native";
import { DeleteFromServerButton } from "./DeleteFromServerButton";

const FILM = {
  Id: "film",
  Type: "Movie",
  Name: "A film",
  ProviderIds: { Tmdb: "10" },
} as BaseItemDto;
const COPY = { type: "radarr", id: 3, size: 1024 ** 3 };

let mockServers: unknown[] = [];
let mockOffline = false;
const mockBack = jest.fn();
const mockFind = jest.fn();
const mockDelete = jest.fn();
const mockDeleteItem = jest.fn();
const mockForget = jest.fn();

jest.mock("@/hooks/useArrServers", () => ({
  useArrServers: () => ({
    servers: { radarr: mockServers, sonarr: [] },
    seerrUrl: "",
  }),
}));
jest.mock("@/hooks/useSeerr", () => ({
  useSeerr: () => ({
    seerrApi: {
      movieDetails: async () => ({ mediaInfo: { id: 28 } }),
      forgetMedia: mockForget,
    },
  }),
}));
jest.mock("@/hooks/useAppRouter", () => ({
  __esModule: true,
  default: () => ({ back: mockBack }),
}));
jest.mock("@/providers/OfflineModeProvider", () => ({
  useOfflineMode: () => mockOffline,
}));
jest.mock("@/utils/atoms/api", () => ({
  apiAtom: jest.requireActual("jotai").atom({}),
}));
jest.mock("@jellyfin/sdk/lib/utils/api", () => ({
  getLibraryApi: () => ({ deleteItem: mockDeleteItem }),
}));
jest.mock("@/utils/seerr/serverDelete", () => ({
  findServerCopies: (...args: unknown[]) => mockFind(...args),
  deleteServerCopy: (...args: unknown[]) => mockDelete(...args),
}));

const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
afterAll(() => alert.mockRestore());

beforeEach(() => {
  jest.clearAllMocks();
  mockServers = [{ id: 0 }];
  mockOffline = false;
  mockFind.mockResolvedValue([COPY]);
  mockDelete.mockResolvedValue(true);
  mockDeleteItem.mockResolvedValue({});
  mockForget.mockResolvedValue(undefined);
});

const show = (item: BaseItemDto) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DeleteFromServerButton item={item} />
    </QueryClientProvider>,
  );
const press = async () => {
  await fireEvent.press(screen.getByLabelText("server_delete.button"));
  await waitFor(() => expect(alert).toHaveBeenCalled());
  return alert.mock.calls[0][2]!;
};

test("deletes nothing until it is confirmed, then all of it", async () => {
  const view = await show({ ...FILM, CanDelete: true });
  const [, confirm] = await press();
  expect(mockDelete).not.toHaveBeenCalled();
  expect(mockDeleteItem).not.toHaveBeenCalled();

  confirm.onPress?.();
  await waitFor(() => expect(mockBack).toHaveBeenCalled());
  expect(mockDelete).toHaveBeenCalledWith(COPY);
  expect(mockDeleteItem).toHaveBeenCalledWith({ itemId: "film" });
  expect(mockForget).toHaveBeenCalledWith(28);
  await view.unmount();
});

test("leaves Jellyfin's copy when Radarr could not delete its own", async () => {
  mockDelete.mockRejectedValue(new Error("409"));
  const view = await show({ ...FILM, CanDelete: true });
  const [, confirm] = await press();
  confirm.onPress?.();
  await waitFor(() =>
    expect(
      screen.getByLabelText("server_delete.button").props.accessibilityState
        ?.disabled,
    ).toBeFalsy(),
  );
  expect(mockDeleteItem).not.toHaveBeenCalled();
  expect(mockBack).not.toHaveBeenCalled();
  await view.unmount();
});

test.each([
  ["someone who may not delete", { servers: [], offline: false }, FILM],
  ["a downloaded copy", { servers: [{ id: 0 }], offline: true }, FILM],
  [
    "an episode",
    { servers: [{ id: 0 }], offline: false },
    { ...FILM, Type: "Episode" as const },
  ],
])("is not there for %s", async (_name, { servers, offline }, item) => {
  mockServers = servers;
  mockOffline = offline;
  const view = await show(item);
  expect(screen.queryByLabelText("server_delete.button")).toBeNull();
  await view.unmount();
});

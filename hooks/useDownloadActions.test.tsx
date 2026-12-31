import { renderHook } from "@testing-library/react-native";
import { Alert } from "react-native";
import type { DownloadSource } from "@/utils/seerr/downloads";
import { useDownloadActions } from "./useDownloadActions";
import { useTVDownloadActions } from "./useTVDownloadActions";

const FILM: DownloadSource = {
  server: "radarr",
  serverId: 0,
  queueId: 12,
  movieId: 3,
};
const mockStop = jest.fn();
const mockPush = jest.fn();
const mockSheet = jest.fn();
const mockOptions = jest.fn();

jest.mock("@/hooks/useStopDownload", () => ({
  useStopDownload: () => mockStop,
}));
jest.mock("@/hooks/useAppRouter", () => ({
  __esModule: true,
  default: () => ({ push: mockPush }),
}));
jest.mock("@/hooks/useActionSheet", () => ({
  useActionSheet: () => ({ showActionSheetWithOptions: mockSheet }),
}));
jest.mock("@/hooks/useTVOptionModal", () => ({
  useTVOptionModal: () => ({ showOptions: mockOptions }),
}));

beforeEach(() => jest.clearAllMocks());

const open = async (source: DownloadSource) => {
  const { result } = await renderHook(() => useDownloadActions());
  result.current(source, "A film");
  const [{ options }, choose] = mockSheet.mock.calls[0];
  return { options: options as string[], choose };
};

describe("the phone's menu on a download", () => {
  test.each([
    ["requests.find_another", true],
    ["requests.stop", false],
  ])("does %s once confirmed", async (label, another) => {
    const alert = jest
      .spyOn(Alert, "alert")
      .mockImplementation(() => undefined);
    const { options, choose } = await open(FILM);
    choose(options.indexOf(label));
    expect(mockStop).not.toHaveBeenCalled();
    alert.mock.calls[0][2]?.[1].onPress?.();
    expect(mockStop).toHaveBeenCalledWith(FILM, another);
    alert.mockRestore();
  });

  test("opens the copies, when they can be looked for", async () => {
    const { options, choose } = await open(FILM);
    choose(options.indexOf("requests.choose_another"));
    expect(mockPush).toHaveBeenCalledWith(
      expect.objectContaining({ params: { source: JSON.stringify(FILM) } }),
    );
    mockSheet.mockClear();
    const unknown = await open({ ...FILM, movieId: undefined });
    expect(unknown.options).not.toContain("requests.choose_another");
  });
});

test("the TV's menu does nothing on the choice it opens on", async () => {
  const { result } = await renderHook(() => useTVDownloadActions());
  result.current(FILM, "A film");
  const { options, onSelect } = mockOptions.mock.calls[0][0];
  onSelect(options.find((o: { selected: boolean }) => o.selected).value);
  expect(mockStop).not.toHaveBeenCalled();
  onSelect("another");
  expect(mockStop).toHaveBeenCalledWith(FILM, true);
});

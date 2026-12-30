import {
  activeTitles,
  downloadLines,
  downloadState,
  episodesLabel,
  waitingRequests,
} from "./downloads";
import {
  type DownloadingItem,
  type MediaRequest,
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from "./types";

const item = (over: Partial<DownloadingItem> = {}): DownloadingItem =>
  ({
    mediaType: MediaType.MOVIE,
    externalId: 1,
    size: 1000,
    sizeLeft: 400,
    status: "downloading",
    estimatedCompletionTime: "2026-12-30T13:00:00.000Z",
    downloadId: "A",
    ...over,
  }) as DownloadingItem;

const episode = (seasonNumber: number, episodeNumber: number) =>
  ({ seasonNumber, episodeNumber }) as DownloadingItem["episode"];

describe("downloadLines", () => {
  test("tells how far a film is and when it ends", () => {
    expect(downloadLines([item()])).toEqual([
      {
        id: "A",
        episodes: [],
        progress: 60,
        state: "downloading",
        completesAt: Date.parse("2026-12-30T13:00:00.000Z"),
      },
    ]);
  });

  // Sonarr lists a season pack once per episode: ten bars for one download.
  test("makes one line of a season pack", () => {
    const lines = downloadLines([
      item({ episode: episode(2, 3) }),
      item({ episode: episode(2, 1) }),
      item({ episode: episode(2, 2) }),
    ]);
    expect(lines).toHaveLength(1);
    expect(episodesLabel(lines[0].episodes)).toBe("S2 E1-E3");
  });

  test("keeps downloads without an id apart", () => {
    const lines = downloadLines([
      item({ downloadId: "" }),
      item({ downloadId: "" }),
    ]);
    expect(lines).toHaveLength(2);
  });

  // Seerr sends null for a stalled torrent, and Sonarr a size of 0 before the
  // torrent's metadata is in.
  test("survives a download with no size and no end", () => {
    const [line] = downloadLines([
      item({
        size: 0,
        sizeLeft: 0,
        estimatedCompletionTime: null as unknown as string,
      }),
    ]);
    expect(line.progress).toBe(0);
    expect(line.completesAt).toBeUndefined();
  });

  test("does not say 100% while something is left", () => {
    expect(downloadLines([item({ sizeLeft: 1 })])[0].progress).toBe(99);
    expect(downloadLines([item({ sizeLeft: 0 })])[0].progress).toBe(100);
  });
});

describe("downloadState", () => {
  test.each([
    ["downloading", "downloading"],
    ["completed", "importing"],
    ["downloadClientUnavailable", "attention"],
    ["delay", "queued"],
    [undefined, "queued"],
  ] as const)("reads %s as %s", (status, state) => {
    expect(downloadState(status)).toBe(state);
  });
});

describe("episodesLabel", () => {
  test("names an episode, a run and several seasons, and nothing for a film", () => {
    expect(episodesLabel([])).toBe("");
    expect(episodesLabel([{ season: 1, episode: 4 }])).toBe("S1 E4");
    expect(
      episodesLabel([
        { season: 1, episode: 1 },
        { season: 3, episode: 8 },
      ]),
    ).toBe("S1-S3");
  });
});

describe("activeTitles", () => {
  const media = (tmdbId: number, downloads: DownloadingItem[]) => ({
    mediaType: MediaType.MOVIE,
    tmdbId,
    downloadStatus: downloads,
  });

  test("keeps each title with a download once, the furthest along first", () => {
    const titles = activeTitles([
      media(1, []),
      media(2, [item({ sizeLeft: 900 })]),
      media(3, [item({ sizeLeft: 100 })]),
      media(2, [item({ sizeLeft: 900 })]),
    ] as never);
    expect(titles.map((title) => title.tmdbId)).toEqual([3, 2]);
  });

  test("puts what is moving above what is queued", () => {
    const titles = activeTitles([
      media(1, [item({ status: "queued", sizeLeft: 10 })]),
      media(2, [item({ sizeLeft: 990 })]),
    ] as never);
    expect(titles.map((title) => title.tmdbId)).toEqual([2, 1]);
  });

  test("shows a download in 4K too", () => {
    const titles = activeTitles([
      { mediaType: MediaType.MOVIE, tmdbId: 9, downloadStatus4k: [item()] },
    ] as never);
    expect(titles).toHaveLength(1);
  });
});

describe("waitingRequests", () => {
  const request = (
    status: MediaRequestStatus,
    mediaStatus: MediaStatus,
    downloads: DownloadingItem[] = [],
  ) =>
    ({
      type: MediaType.MOVIE,
      is4k: false,
      status,
      media: { status: mediaStatus, downloadStatus: downloads },
    }) as unknown as MediaRequest;

  test("keeps what waits for an approval or for a release", () => {
    const pending = request(MediaRequestStatus.PENDING, MediaStatus.PENDING);
    const searching = request(
      MediaRequestStatus.APPROVED,
      MediaStatus.PROCESSING,
    );
    expect(waitingRequests([pending, searching])).toEqual([pending, searching]);
  });

  test("leaves out what is being fetched, here, partly here or refused", () => {
    expect(
      waitingRequests([
        request(MediaRequestStatus.APPROVED, MediaStatus.PROCESSING, [item()]),
        request(MediaRequestStatus.APPROVED, MediaStatus.AVAILABLE),
        request(MediaRequestStatus.APPROVED, MediaStatus.PARTIALLY_AVAILABLE),
        request(MediaRequestStatus.DECLINED, MediaStatus.UNKNOWN),
      ]),
    ).toEqual([]);
  });
});

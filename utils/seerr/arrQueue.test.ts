import axios from "axios";
import {
  type ArrServer,
  arrAddresses,
  canReplace,
  findReleases,
  type QueueRecord,
  queueTitles,
  readQueues,
  replaceDownload,
  stopDownload,
} from "./arrQueue";
import { type DownloadSource, isStuck } from "./downloads";

const SEERR = "http://192.168.1.10:5055";
const server = (over: Partial<ArrServer> = {}): ArrServer => ({
  id: 0,
  hostname: "192.168.1.10",
  port: 8989,
  apiKey: "key",
  ...over,
});
const record = (over: Partial<QueueRecord> = {}): QueueRecord => ({
  id: 1,
  size: 1000,
  sizeleft: 400,
  status: "downloading",
  trackedDownloadStatus: "ok",
  trackedDownloadState: "downloading",
  downloadId: "A",
  series: { id: 5, title: "A series", tmdbId: 50 },
  episode: { seasonNumber: 1, episodeNumber: 1 },
  ...over,
});

describe("arrAddresses", () => {
  // Seerr reaches Sonarr by its container's name, which a phone cannot.
  test.each(["binhex-sonarr", "localhost", "172.18.0.4", "127.0.0.1"])(
    "looks for %s beside Seerr first",
    (hostname) => {
      expect(arrAddresses(server({ hostname }), SEERR)).toEqual([
        "http://192.168.1.10:8989",
        `http://${hostname}:8989`,
      ]);
    },
  );

  test("goes by the address Seerr has when it can be one for everybody", () => {
    expect(
      arrAddresses(
        server({
          hostname: "sonarr.example.com",
          port: 443,
          useSsl: true,
          baseUrl: "/tv/",
        }),
        SEERR,
      )[0],
    ).toBe("https://sonarr.example.com:443/tv");
    expect(arrAddresses(server(), SEERR)).toEqual(["http://192.168.1.10:8989"]);
  });
});

describe("queueTitles", () => {
  test("gathers a title's downloads, a season pack on one line", () => {
    const [title, ...others] = queueTitles("sonarr", [
      record({ episode: { seasonNumber: 1, episodeNumber: 2 } }),
      record(),
      record({
        downloadId: "B",
        sizeleft: 100,
        episode: { seasonNumber: 2, episodeNumber: 1 },
      }),
    ]);
    expect(others).toEqual([]);
    expect(title).toMatchObject({ key: "tv-50", tmdbId: 50, name: "A series" });
    expect(title.lines.map(({ id, progress }) => [id, progress])).toEqual([
      ["B", 90],
      ["A", 60],
    ]);
    expect(title.lines[1].episodes).toEqual([
      { season: 1, episode: 1 },
      { season: 1, episode: 2 },
    ]);
  });

  // A finished download Sonarr will not import stays in its queue for good, and
  // read "Adding to library" for as long.
  test("says why a finished download is not in the library", () => {
    const [title] = queueTitles("sonarr", [
      record({
        sizeleft: 0,
        status: "completed",
        trackedDownloadStatus: "warning",
        trackedDownloadState: "importPending",
        statusMessages: [
          { title: "release", messages: ["Not an upgrade for existing file"] },
        ],
      }),
    ]);
    expect(title.lines[0]).toMatchObject({
      state: "attention",
      reason: "Not an upgrade for existing file",
    });
    expect(isStuck(title)).toBe(true);
  });

  test("leaves an import under way alone", () => {
    const [title] = queueTitles("sonarr", [
      record({ status: "completed", trackedDownloadState: "importing" }),
    ]);
    expect(title.lines[0].state).toBe("importing");
    expect(isStuck(title)).toBe(false);
  });

  test("keeps a series TMDB does not number, by its name", () => {
    const [title] = queueTitles("sonarr", [
      record({ series: { id: 5, title: "Obscure", tmdbId: 0 } }),
    ]);
    expect(title.tmdbId).toBeUndefined();
    expect(title.name).toBe("Obscure");
  });
});

const get = jest.spyOn(axios, "get");
const post = jest.spyOn(axios, "post");
const remove = jest.spyOn(axios, "delete");
beforeEach(() => {
  for (const call of [get, post, remove]) {
    call.mockReset();
    call.mockResolvedValue({ data: {} });
  }
});
afterAll(() => {
  for (const call of [get, post, remove]) call.mockRestore();
});

describe("readQueues", () => {
  // Left alone, Sonarr looks at its download client once a minute: the bar
  // stood still while the torrent came down.
  test("has the server look at its download client while something moves", async () => {
    const now = jest.spyOn(Date, "now").mockReturnValue(1_000_000);
    const moving = [server({ id: 20, hostname: "moving.example" })];
    get.mockResolvedValue({ data: { records: [record()] } });
    await readQueues("sonarr", moving, SEERR);
    await readQueues("sonarr", moving, SEERR);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(
      "http://moving.example:8989/api/v3/command",
      { name: "RefreshMonitoredDownloads" },
      expect.objectContaining({ headers: { "X-Api-Key": "key" } }),
    );
    now.mockReturnValue(1_010_000);
    await readQueues("sonarr", moving, SEERR);
    expect(post).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });

  test("leaves the client alone when nothing is left to fetch", async () => {
    get.mockResolvedValue({ data: { records: [record({ sizeleft: 0 })] } });
    await readQueues(
      "sonarr",
      [server({ id: 21, hostname: "idle.example" })],
      SEERR,
    );
    expect(post).not.toHaveBeenCalled();
  });

  test("keeps the queue when the server will not be told", async () => {
    post.mockRejectedValue(new Error("401"));
    get.mockResolvedValue({ data: { records: [record()] } });
    const titles = await readQueues(
      "sonarr",
      [server({ id: 22, hostname: "deaf.example" })],
      SEERR,
    );
    expect(titles).toHaveLength(1);
  });

  // Ten entries is what Sonarr gives unless asked, and all that Seerr reads.
  test("asks for the whole queue, with the server's key", async () => {
    get.mockResolvedValue({ data: { records: [record()] } });
    await readQueues("sonarr", [server()], SEERR);
    const [url, options] = get.mock.calls[0];
    expect(url).toBe("http://192.168.1.10:8989/api/v3/queue");
    expect(options?.params).toMatchObject({ pageSize: 1000 });
    expect(options?.headers).toEqual({ "X-Api-Key": "key" });
  });

  test("tries the other address, and remembers which one answered", async () => {
    const away = server({ id: 7, hostname: "sonarr.example.com" });
    get.mockImplementation(async (url) => {
      if (url.includes("example.com")) throw new Error("Network Error");
      return { data: { records: [] } };
    });
    expect(await readQueues("sonarr", [away], SEERR)).toEqual([]);
    get.mockClear();
    await readQueues("sonarr", [away], SEERR);
    expect(get).toHaveBeenCalledTimes(1);
  });

  test("leaves it to Seerr when nothing answers, or something else does", async () => {
    get.mockRejectedValue(new Error("Network Error"));
    expect(await readQueues("sonarr", [server()], SEERR)).toBeUndefined();
    get.mockResolvedValue({ data: "<html>" });
    expect(await readQueues("sonarr", [server()], SEERR)).toBeUndefined();
    expect(await readQueues("sonarr", [], SEERR)).toBeUndefined();
  });
});

describe("acting on a download", () => {
  const film: DownloadSource = {
    server: "radarr",
    serverId: 0,
    queueId: 12,
    movieId: 3,
  };
  const target = (source: DownloadSource) => ({
    server: server({ port: 7878 }),
    seerrUrl: SEERR,
    source,
  });
  const API = "http://192.168.1.10:7878/api/v3";

  test("knows where each download stands, a pack by its season", () => {
    const [{ lines }] = queueTitles(
      "sonarr",
      [
        record({ id: 1, seriesId: 5, episodeId: 101 }),
        record({
          id: 2,
          seriesId: 5,
          episodeId: 102,
          episode: { seasonNumber: 1, episodeNumber: 2 },
        }),
        record({ id: 3, seriesId: 5, episodeId: 103, downloadId: "B" }),
      ],
      4,
    );
    const pack = lines.find(({ id }) => id === "A")?.source;
    expect(pack).toMatchObject({ serverId: 4, seriesId: 5, season: 1 });
    expect(pack?.episodeId).toBeUndefined();
    expect(lines.find(({ id }) => id === "B")?.source).toMatchObject({
      queueId: 3,
      episodeId: 103,
    });
    expect(canReplace(pack!)).toBe(true);
    expect(canReplace({ server: "sonarr", serverId: 0, queueId: 1 })).toBe(
      false,
    );
  });

  test("lists the copies most people share first", async () => {
    get.mockResolvedValue({
      data: [
        { guid: "a", seeders: 1 },
        { guid: "b", seeders: 98 },
        { guid: "c" },
      ],
    });
    const found = await findReleases(target(film));
    expect(found.map(({ guid }) => guid)).toEqual(["b", "a", "c"]);
    expect(get).toHaveBeenCalledWith(
      `${API}/release`,
      expect.objectContaining({ params: { movieId: 3 } }),
    );
  });

  test.each([
    [false, true],
    [true, false],
  ])("stops one, looking for another: %s", async (another, skipRedownload) => {
    await stopDownload(target(film), { another });
    expect(remove).toHaveBeenCalledWith(
      `${API}/queue/12`,
      expect.objectContaining({
        params: { removeFromClient: true, blocklist: true, skipRedownload },
      }),
    );
  });

  // Losing the one under way for a copy that never came would be worse.
  test("keeps the download when the new copy is refused", async () => {
    post.mockRejectedValue(new Error("500"));
    await expect(
      replaceDownload(target(film), { guid: "b", indexerId: 2 }),
    ).rejects.toThrow("500");
    expect(remove).not.toHaveBeenCalled();

    post.mockResolvedValue({ data: {} });
    await replaceDownload(target(film), { guid: "b", indexerId: 2 });
    expect(post).toHaveBeenLastCalledWith(
      `${API}/release`,
      { guid: "b", indexerId: 2 },
      expect.anything(),
    );
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

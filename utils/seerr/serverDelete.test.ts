import axios from "axios";
import type { ArrServer } from "./arrQueue";
import { deleteServerCopy, findServerCopies } from "./serverDelete";

const SEERR = "http://192.168.1.10:5055";
const RADARR = "http://192.168.1.10:7878/api/v3";
const HASH = "A".repeat(40);
const OTHER = "b".repeat(40);
const server: ArrServer = {
  id: 0,
  hostname: "192.168.1.10",
  port: 7878,
  apiKey: "key",
};
const QBITTORRENT = {
  enable: true,
  implementation: "QBittorrent",
  fields: [
    { name: "host", value: "qbittorrent" },
    { name: "port", value: 8080 },
  ],
};

const get = jest.spyOn(axios, "get");
const post = jest.spyOn(axios, "post");
const remove = jest.spyOn(axios, "delete");
afterAll(() => {
  for (const call of [get, post, remove]) call.mockRestore();
});

let answers: Record<string, unknown>;
beforeEach(() => {
  jest.clearAllMocks();
  answers = {
    [`${RADARR}/movie`]: [{ id: 3, tmdbId: 10, sizeOnDisk: 700 }],
    [`${RADARR}/history/movie`]: [
      { downloadId: HASH },
      { downloadId: HASH },
      { downloadId: OTHER },
      // A usenet download, and the word qBittorrent takes for every torrent.
      { downloadId: "SABnzbd_nzo_abc" },
      { downloadId: "all" },
      {},
    ],
    [`${RADARR}/downloadclient`]: [QBITTORRENT],
    "http://192.168.1.10:8080/api/v2/app/version": "v5.3.1",
  };
  get.mockImplementation(async (url) => {
    if (!(url in answers)) throw new Error(`Network Error: ${url}`);
    return { data: answers[url] };
  });
  post.mockResolvedValue({ data: "" });
  remove.mockResolvedValue({ data: {} });
});

const film = async () =>
  (await findServerCopies("radarr", [server], SEERR, { tmdbId: 10 }))[0];

describe("findServerCopies", () => {
  test("finds the title, once when a server is listed twice", async () => {
    const copies = await findServerCopies(
      "radarr",
      [server, { ...server, id: 1 }],
      SEERR,
      { tmdbId: 10 },
    );
    expect(copies).toEqual([
      expect.objectContaining({ id: 3, size: 700, type: "radarr" }),
    ]);
  });

  // Every film on the server, should the filter be ignored.
  test("takes nothing but the title asked for", async () => {
    answers[`${RADARR}/movie`] = [
      { id: 1, tmdbId: 8 },
      { id: 2, tmdbId: 9 },
    ];
    expect(
      await findServerCopies("radarr", [server], SEERR, { tmdbId: 10 }),
    ).toEqual([]);
  });

  test("asks nothing without the title's number", async () => {
    expect(
      await findServerCopies("radarr", [server], SEERR, { tvdbId: 10 }),
    ).toEqual([]);
    expect(get).not.toHaveBeenCalled();
  });

  test("does not take silence for a no", async () => {
    delete answers[`${RADARR}/movie`];
    await expect(
      findServerCopies("radarr", [server], SEERR, { tmdbId: 10 }),
    ).rejects.toThrow("Network Error");
  });
});

describe("deleteServerCopy", () => {
  // The torrent holds the same bytes: without it the disk gets nothing back.
  test("deletes the files, then the torrents they came from", async () => {
    expect(await deleteServerCopy(await film())).toBe(true);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith(
      `${RADARR}/movie/3`,
      expect.objectContaining({ params: { deleteFiles: true } }),
    );
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(
      "http://192.168.1.10:8080/api/v2/torrents/delete",
      `hashes=${HASH.toLowerCase()}|${OTHER}&deleteFiles=true`,
      expect.anything(),
    );
  });

  test("leaves the torrents when the title could not be deleted", async () => {
    remove.mockRejectedValue(new Error("409"));
    await expect(deleteServerCopy(await film())).rejects.toThrow("409");
    expect(post).not.toHaveBeenCalled();
  });

  test("says so when the torrents stay", async () => {
    delete answers["http://192.168.1.10:8080/api/v2/app/version"];
    expect(await deleteServerCopy(await film())).toBe(false);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  test("sends qBittorrent nothing when no torrent is known", async () => {
    answers[`${RADARR}/history/movie`] = [{ downloadId: "all" }];
    expect(await deleteServerCopy(await film())).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });
});

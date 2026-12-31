import axios from "axios";
import {
  ARR_QUEUE_TIMEOUT_MS,
  ARR_RELEASES_TIMEOUT_MS,
} from "@/constants/Seerr";
import { type ArrServer, arrAddresses, readArr } from "./arrQueue";

/*
 * Deleting a film or a series from the server, for good. Its library files are
 * half of it: the download client keeps the torrent it came from, a second copy
 * or a second name of the same file, and either way the disk gets nothing back
 * until that goes too. And Radarr or Sonarr has to forget the title, or it
 * fetches it again.
 */

/** A title in Radarr or Sonarr, and what deleting it takes. */
export interface ServerCopy {
  type: "radarr" | "sonarr";
  server: ArrServer;
  /** Where the server answered from here. */
  address: string;
  id: number;
  size: number;
}

interface ArrTitle {
  id: number;
  tmdbId?: number;
  tvdbId?: number;
  sizeOnDisk?: number;
  statistics?: { sizeOnDisk?: number };
}

interface DownloadClient {
  enable?: boolean;
  implementation?: string;
  fields?: { name: string; value?: unknown }[];
}

/** The number Radarr (TMDB) or Sonarr (TheTVDB) knows a title by. */
export interface TitleIds {
  tmdbId?: number;
  tvdbId?: number;
}

/**
 * Where the title is, on every server of its kind. Throws when one of them
 * cannot be asked: taken for a no, that would leave a server that fetches the
 * title again.
 */
export const findServerCopies = async (
  type: "radarr" | "sonarr",
  servers: ArrServer[],
  seerrUrl: string,
  { tmdbId, tvdbId }: TitleIds,
): Promise<ServerCopy[]> => {
  const key = type === "radarr" ? "tmdbId" : "tvdbId";
  const wanted = type === "radarr" ? tmdbId : tvdbId;
  if (!wanted) return [];
  const distinct = new Map(
    servers.map((server) => [
      `${server.hostname}:${server.port}${server.baseUrl ?? ""}`,
      server,
    ]),
  );
  const found = await Promise.all(
    [...distinct.values()].map(async (server) => {
      const { address, data } = await readArr<ArrTitle[]>(
        type,
        server,
        seerrUrl,
        type === "radarr" ? "movie" : "series",
        { [key]: wanted },
        Array.isArray,
      );
      // Checked again here: a server that ignored the filter would hand over
      // its whole library.
      return data
        .filter((title) => title[key] === wanted)
        .map(
          (title): ServerCopy => ({
            type,
            server,
            address,
            id: title.id,
            size: title.statistics?.sizeOnDisk ?? title.sizeOnDisk ?? 0,
          }),
        );
    }),
  );
  return found.flat();
};

/** Every torrent a title was fetched with, by its hash. */
const torrentsOf = async (
  { type, address, id }: ServerCopy,
  headers: Record<string, string>,
): Promise<string[]> => {
  const { data } = await axios.get<{ downloadId?: string }[]>(
    `${address}/api/v3/history/${type === "radarr" ? "movie" : "series"}`,
    {
      params: type === "radarr" ? { movieId: id } : { seriesId: id },
      headers,
      timeout: ARR_RELEASES_TIMEOUT_MS,
    },
  );
  const hashes = data.flatMap(({ downloadId }) =>
    // qBittorrent takes the word "all" for every torrent it has: nothing but a
    // hash may reach it.
    downloadId && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(downloadId)
      ? [downloadId.toLowerCase()]
      : [],
  );
  return [...new Set(hashes)];
};

/** The qBittorrents a server downloads with, as addresses to try from here. */
const qbittorrents = (
  clients: DownloadClient[],
  arrAddress: string,
): string[][] =>
  clients
    .filter(
      ({ enable, implementation }) =>
        enable !== false && implementation === "QBittorrent",
    )
    .map(({ fields }) => {
      const field = (name: string) =>
        fields?.find((entry) => entry.name === name)?.value;
      return arrAddresses(
        {
          id: 0,
          apiKey: "",
          hostname: String(field("host") ?? "localhost"),
          port: Number(field("port") ?? 8080),
          useSsl: field("useSsl") === true,
          baseUrl: field("urlBase") ? `/${field("urlBase")}` : "",
        },
        arrAddress,
      );
    });

/** Deletes torrents with their files, at the first address that answers. */
const deleteTorrents = async (addresses: string[], hashes: string[]) => {
  let failure: unknown;
  for (const address of addresses) {
    const api = `${address.replace(/([^:])\/{2,}/g, "$1/")}/api/v2`;
    try {
      // Refused unless it asks no password of this network: Radarr does not
      // hand over the one it uses.
      await axios.get(`${api}/app/version`, { timeout: ARR_QUEUE_TIMEOUT_MS });
    } catch (e) {
      failure = e;
      continue;
    }
    await axios.post(
      `${api}/torrents/delete`,
      `hashes=${hashes.join("|")}&deleteFiles=true`,
      {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        timeout: ARR_QUEUE_TIMEOUT_MS,
      },
    );
    return;
  }
  throw failure;
};

/**
 * Deletes a title from Radarr or Sonarr with its files, then the torrents it
 * came from. Answers whether those are gone as well: by then the title is, and
 * a download client out of reach is no reason to call the whole thing failed.
 */
export const deleteServerCopy = async (copy: ServerCopy): Promise<boolean> => {
  const { type, address, id, server } = copy;
  const headers = { "X-Api-Key": server.apiKey };
  // Read first: the history goes with the title.
  const left = await Promise.all([
    torrentsOf(copy, headers),
    axios.get<DownloadClient[]>(`${address}/api/v3/downloadclient`, {
      headers,
      timeout: ARR_QUEUE_TIMEOUT_MS,
    }),
  ]).catch(() => undefined);

  await axios.delete(
    `${address}/api/v3/${type === "radarr" ? "movie" : "series"}/${id}`,
    {
      params: { deleteFiles: true },
      headers,
      timeout: ARR_RELEASES_TIMEOUT_MS,
    },
  );

  if (!left) return false;
  const [hashes, { data: clients }] = left;
  if (hashes.length === 0) return true;
  const boxes = qbittorrents(clients, address);
  if (boxes.length === 0) return false;
  const done = await Promise.allSettled(
    boxes.map((addresses) => deleteTorrents(addresses, hashes)),
  );
  return done.every(({ status }) => status === "fulfilled");
};

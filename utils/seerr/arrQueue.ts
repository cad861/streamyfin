import axios from "axios";
import {
  ARR_CLIENT_CHECK_MS,
  ARR_QUEUE_PAGE_SIZE,
  ARR_QUEUE_TIMEOUT_MS,
  ARR_RELEASES_TIMEOUT_MS,
} from "@/constants/Seerr";
import { writeToLog } from "@/utils/log";
import {
  type ActiveTitle,
  byProgress,
  type DownloadLine,
  type DownloadSource,
  type DownloadState,
  downloadState,
  progressOf,
} from "./downloads";
import { MediaType } from "./types";

/*
 * Radarr's and Sonarr's download queues, read from them. Seerr only takes the
 * first ten entries of each: a few finished downloads that wait to be imported
 * fill those, and hide everything fetched since.
 */

/** A Radarr or Sonarr server, as Seerr's settings describe it. */
export interface ArrServer {
  id: number;
  hostname: string;
  port: number;
  apiKey: string;
  useSsl?: boolean;
  baseUrl?: string;
}

/** An entry of a queue. Radarr's has a movie, Sonarr's a series and an episode. */
export interface QueueRecord {
  id: number;
  size: number;
  sizeleft: number;
  status?: string;
  trackedDownloadStatus?: string;
  trackedDownloadState?: string;
  statusMessages?: { title?: string; messages?: string[] }[];
  errorMessage?: string;
  estimatedCompletionTime?: string;
  downloadId?: string;
  movieId?: number;
  seriesId?: number;
  episodeId?: number;
  movie?: { title?: string; tmdbId?: number };
  series?: { id?: number; title?: string; tmdbId?: number };
  episode?: { seasonNumber: number; episodeNumber: number };
}

/** Names and addresses that mean something inside Docker or on the server only. */
const INSIDE_ONLY = /^(?:[^.:]+|127\..+|172\.(?:1[6-9]|2\d|3[01])\..+)$/;

/**
 * Where a server may answer from this device, the likeliest first. Seerr often
 * knows it by the name of its container, which only Docker resolves: its port
 * is then most often open on the machine Seerr is on.
 */
export const arrAddresses = (
  { hostname, port, useSsl, baseUrl }: ArrServer,
  seerrUrl: string,
): string[] => {
  const path = (baseUrl ?? "").replace(/\/+$/, "");
  const known = `${useSsl ? "https" : "http"}://${hostname}:${port}${path}`;
  const [, seerrHost] = /^https?:\/\/(\[[^\]]+\]|[^/:]+)/i.exec(seerrUrl) ?? [];
  if (!seerrHost || seerrHost === hostname) return [known];
  const beside = `${useSsl ? "https" : "http"}://${seerrHost}:${port}${path}`;
  return INSIDE_ONLY.test(hostname) ? [beside, known] : [known, beside];
};

/** What is wrong with an entry, in the words of the server that says it. */
const reasonOf = ({ statusMessages, errorMessage }: QueueRecord) =>
  statusMessages?.flatMap(({ messages }) => messages ?? []).find(Boolean) ??
  (errorMessage || statusMessages?.find(({ title }) => title)?.title);

const stateOf = (record: QueueRecord): DownloadState => {
  const stage = record.trackedDownloadState?.toLowerCase();
  const troubled =
    !!record.trackedDownloadStatus &&
    record.trackedDownloadStatus.toLowerCase() !== "ok";
  if (stage === "importblocked" || stage?.startsWith("failed"))
    return "attention";
  if (stage === "importpending" || stage === "importing")
    return troubled ? "attention" : "importing";
  // A stalled torrent is a warning too, and may still move: with bytes to
  // come, only what the download client itself reports counts.
  return downloadState(record.status);
};

/** The titles of a queue, one line per download as in downloadLines. */
export const queueTitles = (
  type: "radarr" | "sonarr",
  records: QueueRecord[],
  serverId?: number,
): ActiveTitle[] => {
  const mediaType = type === "radarr" ? MediaType.MOVIE : MediaType.TV;
  const titles = new Map<
    string,
    { title: ActiveTitle; lines: Map<string, DownloadLine> }
  >();
  for (const record of records) {
    const about = record.movie ?? record.series;
    if (!about) continue;
    const tmdbId = about.tmdbId || undefined;
    const key = `${mediaType}-${tmdbId ?? about.title}`;
    const entry = titles.get(key) ?? {
      title: { key, mediaType, tmdbId, name: about.title, lines: [] },
      lines: new Map<string, DownloadLine>(),
    };
    titles.set(key, entry);

    const id = record.downloadId || String(record.id);
    const completesAt = Date.parse(record.estimatedCompletionTime ?? "");
    const state = stateOf(record);
    const line = entry.lines.get(id) ?? {
      id,
      episodes: [],
      progress: progressOf({ size: record.size, sizeLeft: record.sizeleft }),
      state,
      completesAt: Number.isNaN(completesAt) ? undefined : completesAt,
      reason: state === "attention" ? reasonOf(record) : undefined,
      source:
        serverId === undefined
          ? undefined
          : {
              server: type,
              serverId,
              queueId: record.id,
              movieId: record.movieId,
              seriesId: record.seriesId,
              season: record.episode?.seasonNumber,
              episodeId: record.episodeId,
            },
    };
    // A second episode makes it a pack, which one episode does not stand for.
    if (line.source && line.source.episodeId !== record.episodeId)
      line.source.episodeId = undefined;
    if (record.episode)
      line.episodes.push({
        season: record.episode.seasonNumber,
        episode: record.episode.episodeNumber,
      });
    entry.lines.set(id, line);
  }
  return [...titles.values()].map(({ title, lines }) => {
    const sorted = [...lines.values()].sort(byProgress);
    for (const { episodes } of sorted)
      episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);
    return { ...title, lines: sorted };
  });
};

/** The address each server last answered at, so that a poll does not search again. */
const answeredAt = new Map<string, string>();

const serverKey = (
  type: "radarr" | "sonarr",
  server: ArrServer,
  seerrUrl: string,
) => `${type}-${server.id}-${seerrUrl}`;

/** When each address was last told to look at its download client. */
const checkedAt = new Map<string, number>();

/**
 * What the Refresh button of Radarr's and Sonarr's own queue does. Nothing
 * waits for it: the next poll reads what it changed.
 */
const checkClient = (address: string, apiKey: string) => {
  const now = Date.now();
  if (now - (checkedAt.get(address) ?? 0) < ARR_CLIENT_CHECK_MS) return;
  checkedAt.set(address, now);
  axios
    .post(
      `${address}/api/v3/command`,
      { name: "RefreshMonitoredDownloads" },
      { headers: { "X-Api-Key": apiKey }, timeout: ARR_QUEUE_TIMEOUT_MS },
    )
    // Without it the queue only moves once a minute, as it did.
    .catch(() => undefined);
};

/** Reads from a server, at whichever of its addresses answers from here. */
export const readArr = async <T>(
  type: "radarr" | "sonarr",
  server: ArrServer,
  seerrUrl: string,
  path: string,
  params: Record<string, unknown>,
  /** Something else can answer on that port, with a page of its own. */
  isAnswer: (data: T | undefined) => boolean,
): Promise<{ address: string; data: T }> => {
  const known = serverKey(type, server, seerrUrl);
  const last = answeredAt.get(known);
  const addresses = arrAddresses(server, seerrUrl);
  let failure: unknown;
  for (const address of last
    ? [last, ...addresses.filter((other) => other !== last)]
    : addresses) {
    try {
      const { data } = await axios.get<T>(`${address}/api/v3/${path}`, {
        params,
        headers: { "X-Api-Key": server.apiKey },
        timeout: ARR_QUEUE_TIMEOUT_MS,
      });
      if (!isAnswer(data)) throw new Error("Not an answer of its own");
      answeredAt.set(known, address);
      return { address, data };
    } catch (e) {
      failure = e;
    }
  }
  answeredAt.delete(known);
  throw failure;
};

const readQueue = async (
  type: "radarr" | "sonarr",
  server: ArrServer,
  seerrUrl: string,
): Promise<QueueRecord[]> => {
  const { address, data } = await readArr<{ records: QueueRecord[] }>(
    type,
    server,
    seerrUrl,
    "queue",
    {
      pageSize: ARR_QUEUE_PAGE_SIZE,
      includeMovie: true,
      includeSeries: true,
      includeEpisode: true,
    },
    (answer) => Array.isArray(answer?.records),
  );
  if (data.records.some(({ sizeleft }) => sizeleft > 0))
    checkClient(address, server.apiKey);
  return data.records;
};

/** One entry per title, when two servers fetch the same one. */
const merged = (lists: ActiveTitle[][]): ActiveTitle[] => {
  const titles = new Map<string, ActiveTitle>();
  for (const title of lists.flat()) {
    const same = titles.get(title.key);
    titles.set(
      title.key,
      same
        ? { ...same, lines: [...same.lines, ...title.lines].sort(byProgress) }
        : title,
    );
  }
  return [...titles.values()];
};

/**
 * What every server of a kind is fetching. Undefined when one of them does not
 * answer, away from home for instance, or when there is none: Seerr's own
 * account of it stands in.
 */
export const readQueues = async (
  type: "radarr" | "sonarr",
  servers: ArrServer[],
  seerrUrl: string,
): Promise<ActiveTitle[] | undefined> => {
  if (servers.length === 0) return undefined;
  // A server for 4K is often the same one, listed twice.
  const distinct = [
    ...new Map(
      servers.map((server) => [
        `${server.hostname}:${server.port}${server.baseUrl ?? ""}`,
        server,
      ]),
    ).values(),
  ];
  try {
    const queues = await Promise.all(
      distinct.map((server) => readQueue(type, server, seerrUrl)),
    );
    return merged(
      queues.map((records, i) => queueTitles(type, records, distinct[i].id)),
    );
  } catch (e) {
    writeToLog(
      "WARN",
      `Could not read ${type}'s queue: ${e instanceof Error ? e.message : e}`,
    );
    return undefined;
  }
};

/** A copy an indexer has of a film or an episode, as Radarr and Sonarr list it. */
export interface ArrRelease {
  guid: string;
  indexerId: number;
  title: string;
  size: number;
  protocol?: string;
  /** Torrents only: how many people have the whole of it. */
  seeders?: number;
  quality?: { quality?: { name?: string } };
  /** Why it would not have been picked by itself. */
  rejections?: string[];
}

export interface ArrTarget {
  server: ArrServer;
  seerrUrl: string;
  source: DownloadSource;
}

/**
 * Where to send an action: the address the queue was just read at. No other is
 * tried after it, or an answer lost on the way would act twice.
 */
const actionOn = ({ server, seerrUrl, source }: ArrTarget) => ({
  address:
    answeredAt.get(serverKey(source.server, server, seerrUrl)) ??
    arrAddresses(server, seerrUrl)[0],
  headers: { "X-Api-Key": server.apiKey },
});

/** Whether there is enough to look for another copy by. */
export const canReplace = ({
  movieId,
  episodeId,
  seriesId,
  season,
}: DownloadSource): boolean =>
  !!movieId || !!episodeId || (!!seriesId && season !== undefined);

/** Every copy the indexers have, those most people share first. */
export const findReleases = async (
  target: ArrTarget,
  signal?: AbortSignal,
): Promise<ArrRelease[]> => {
  const { address, headers } = actionOn(target);
  const { movieId, episodeId, seriesId, season } = target.source;
  const { data } = await axios.get<ArrRelease[]>(`${address}/api/v3/release`, {
    params: movieId
      ? { movieId }
      : episodeId
        ? { episodeId }
        : { seriesId, seasonNumber: season },
    headers,
    timeout: ARR_RELEASES_TIMEOUT_MS,
    signal,
  });
  if (!Array.isArray(data)) throw new Error("Not a list of releases");
  return [...data].sort((a, b) => (b.seeders ?? 0) - (a.seeders ?? 0));
};

/**
 * Stops a download, deletes what it fetched, and keeps the same copy from being
 * picked again. With `another`, the server looks for the next best by itself.
 */
export const stopDownload = async (
  target: ArrTarget,
  { another = false }: { another?: boolean } = {},
): Promise<void> => {
  const { address, headers } = actionOn(target);
  await axios.delete(`${address}/api/v3/queue/${target.source.queueId}`, {
    params: {
      removeFromClient: true,
      blocklist: true,
      skipRedownload: !another,
    },
    headers,
    timeout: ARR_RELEASES_TIMEOUT_MS,
  });
};

/** Fetches the copy chosen, and only then stops the one it replaces. */
export const replaceDownload = async (
  target: ArrTarget,
  { guid, indexerId }: Pick<ArrRelease, "guid" | "indexerId">,
): Promise<void> => {
  const { address, headers } = actionOn(target);
  await axios.post(
    `${address}/api/v3/release`,
    { guid, indexerId },
    { headers, timeout: ARR_RELEASES_TIMEOUT_MS },
  );
  await stopDownload(target);
};

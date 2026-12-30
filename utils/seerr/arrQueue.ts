import axios from "axios";
import { ARR_QUEUE_PAGE_SIZE, ARR_QUEUE_TIMEOUT_MS } from "@/constants/Seerr";
import { writeToLog } from "@/utils/log";
import {
  type ActiveTitle,
  byProgress,
  type DownloadLine,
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
    };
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

const readQueue = async (
  type: "radarr" | "sonarr",
  server: ArrServer,
  seerrUrl: string,
): Promise<QueueRecord[]> => {
  const known = `${type}-${server.id}-${seerrUrl}`;
  const last = answeredAt.get(known);
  const addresses = arrAddresses(server, seerrUrl);
  let failure: unknown;
  for (const address of last
    ? [last, ...addresses.filter((other) => other !== last)]
    : addresses) {
    try {
      const { data } = await axios.get<{ records?: QueueRecord[] }>(
        `${address}/api/v3/queue`,
        {
          params: {
            pageSize: ARR_QUEUE_PAGE_SIZE,
            includeMovie: true,
            includeSeries: true,
            includeEpisode: true,
          },
          headers: { "X-Api-Key": server.apiKey },
          timeout: ARR_QUEUE_TIMEOUT_MS,
        },
      );
      // Something else can answer on that port, with a page of its own.
      if (!Array.isArray(data?.records)) throw new Error("Not a queue");
      answeredAt.set(known, address);
      return data.records;
    } catch (e) {
      failure = e;
    }
  }
  answeredAt.delete(known);
  throw failure;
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
    return queueTitles(type, queues.flat());
  } catch (e) {
    writeToLog(
      "WARN",
      `Could not read ${type}'s queue: ${e instanceof Error ? e.message : e}`,
    );
    return undefined;
  }
};

import { requestDownloads } from "./requestCard";
import {
  type DownloadingItem,
  type MediaInfo,
  type MediaRequest,
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from "./types";

/*
 * What Radarr and Sonarr are fetching, as the Requests page shows it. Seerr
 * reads their queues every minute and hangs each entry on its title, which
 * anyone may see. It reads the first ten entries only: an administrator's app
 * asks Radarr and Sonarr themselves (arrQueue.ts), this is what the others get.
 */

export type DownloadState =
  "downloading" | "queued" | "paused" | "importing" | "attention";

/** Where a download stands in Radarr or Sonarr, for an action on it. */
export interface DownloadSource {
  server: "radarr" | "sonarr";
  /** The server's id in Seerr's settings: its key is not carried around. */
  serverId: number;
  queueId: number;
  movieId?: number;
  seriesId?: number;
  season?: number;
  /** Missing for a pack: what replaces it is looked for by season. */
  episodeId?: number;
}

/** One download: a film, an episode, or the episodes one release brings. */
export interface DownloadLine {
  id: string;
  /** The episodes it brings, in order; none for a film. */
  episodes: { season: number; episode: number }[];
  /** 0 to 100. */
  progress: number;
  state: DownloadState;
  /** When it should be done, in epoch milliseconds, if anyone knows. */
  completesAt?: number;
  /** What Radarr or Sonarr says is wrong, in its own words. */
  reason?: string;
  /** Only when it was read from Radarr or Sonarr, by an administrator. */
  source?: DownloadSource;
}

/** A title with at least one download under way. */
export interface ActiveTitle {
  key: string;
  mediaType: MediaType;
  /** Missing when Sonarr does not know the series' number at TMDB. */
  tmdbId?: number;
  /** Its name, when the queue has it, to show before Seerr's details are in. */
  name?: string;
  lines: DownloadLine[];
}

/** Sonarr's and Radarr's queue statuses, which both write in camel case. */
const STATES: Record<string, DownloadState> = {
  downloading: "downloading",
  paused: "paused",
  // Fetched, and being moved into the library.
  completed: "importing",
  warning: "attention",
  failed: "attention",
  downloadclientunavailable: "attention",
};

export const downloadState = (status?: string | null): DownloadState =>
  STATES[status?.toLowerCase() ?? ""] ?? "queued";

/** Kept under 100 until nothing is left: 99.6% is not done. */
export const progressOf = ({
  size,
  sizeLeft,
}: Pick<DownloadingItem, "size" | "sizeLeft">): number => {
  if (!size) return 0;
  const percent = ((size - sizeLeft) / size) * 100;
  return Math.max(0, Math.min(sizeLeft > 0 ? 99 : 100, Math.round(percent)));
};

/**
 * One line per download. A season pack is one download that Sonarr lists once
 * per episode, each time at the size of the whole.
 */
export const downloadLines = (items: DownloadingItem[]): DownloadLine[] => {
  const byDownload = new Map<string, DownloadingItem[]>();
  items.forEach((item, index) => {
    const id = item.downloadId || `${item.externalId}-${index}`;
    byDownload.set(id, [...(byDownload.get(id) ?? []), item]);
  });
  return [...byDownload].map(([id, group]) => {
    const [first] = group;
    // Seerr sends null for a download no one can tell the end of.
    const completesAt = Date.parse(first.estimatedCompletionTime ?? "");
    return {
      id,
      episodes: group
        .flatMap(({ episode }) =>
          episode
            ? [{ season: episode.seasonNumber, episode: episode.episodeNumber }]
            : [],
        )
        .sort((a, b) => a.season - b.season || a.episode - b.episode),
      progress: progressOf(first),
      state: downloadState(first.status),
      completesAt: Number.isNaN(completesAt) ? undefined : completesAt,
    };
  });
};

/** "S2 E5", "S2 E1-E8" for a run of a season, "S1-S3" for several; "" for a film. */
export const episodesLabel = (episodes: DownloadLine["episodes"]): string => {
  const first = episodes.at(0);
  const last = episodes.at(-1);
  if (!first || !last) return "";
  if (first.season !== last.season) return `S${first.season}-S${last.season}`;
  if (first.episode === last.episode)
    return `S${first.season} E${first.episode}`;
  return `S${first.season} E${first.episode}-E${last.episode}`;
};

const STATE_ORDER: DownloadState[] = [
  "downloading",
  "importing",
  "queued",
  "paused",
  "attention",
];

export const byProgress = (a: DownloadLine, b: DownloadLine) =>
  STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) ||
  b.progress - a.progress;

/** The titles in the order the page lists them, each one's lines sorted. */
export const inOrder = (titles: ActiveTitle[]): ActiveTitle[] =>
  [...titles].sort((a, b) => byProgress(a.lines[0], b.lines[0]));

/** A title nothing moves for: every download of it waits for somebody. */
export const isStuck = ({ lines }: ActiveTitle): boolean =>
  lines.every(({ state }) => state === "attention");

type TrackedMedia = Pick<
  MediaInfo,
  "mediaType" | "tmdbId" | "downloadStatus" | "downloadStatus4k"
>;

/**
 * The titles being downloaded, what moves first and nearest its end on top.
 * The same title comes from several lists, so each is counted once.
 */
export const activeTitles = (media: TrackedMedia[]): ActiveTitle[] => {
  const titles = new Map<string, ActiveTitle>();
  for (const { mediaType, tmdbId, downloadStatus, downloadStatus4k } of media) {
    if (!mediaType || !tmdbId) continue;
    const key = `${mediaType}-${tmdbId}`;
    if (titles.has(key)) continue;
    const lines = downloadLines([
      ...(downloadStatus ?? []),
      ...(downloadStatus4k ?? []),
    ]).sort(byProgress);
    if (lines.length > 0) titles.set(key, { key, mediaType, tmdbId, lines });
  }
  return inOrder([...titles.values()]);
};

/**
 * The requests nothing is being fetched for yet: those waiting for an approval,
 * and those approved that no release was found for.
 */
export const waitingRequests = (requests: MediaRequest[]): MediaRequest[] =>
  requests.filter((request) => {
    if (requestDownloads(request).length > 0) return false;
    if (request.status === MediaRequestStatus.PENDING) return true;
    if (request.status !== MediaRequestStatus.APPROVED) return false;
    // A series partly there is one still on air as often as not: it would stay
    // in the list between two episodes, for years.
    const status = request.is4k
      ? request.media?.status4k
      : request.media?.status;
    return (
      status !== MediaStatus.AVAILABLE &&
      status !== MediaStatus.PARTIALLY_AVAILABLE
    );
  });

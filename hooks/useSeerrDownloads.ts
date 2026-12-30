import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useMemo } from "react";
import {
  ARR_QUEUE_REFRESH_MS,
  ARR_SERVERS_STALE_MS,
  SEERR_DOWNLOAD_REFRESH_MS,
  SEERR_WAITING_REQUESTS_TAKE,
} from "@/constants/Seerr";
import { useSeerr } from "@/hooks/useSeerr";
import { readQueues } from "@/utils/seerr/arrQueue";
import {
  activeTitles,
  inOrder,
  isStuck,
  waitingRequests,
} from "@/utils/seerr/downloads";
import {
  canSeeRecentlyAdded,
  hasPermission,
  Permission,
} from "@/utils/seerr/permissions";
import { MediaType } from "@/utils/seerr/types";

/**
 * Radarr's and Sonarr's own queues, whole, for an administrator: Seerr hands
 * over their addresses and keys, which stay in memory. A side that cannot be
 * reached from here is left undefined.
 */
const useArrQueues = () => {
  const { seerrApi, seerrUser } = useSeerr();
  const focused = useIsFocused();
  const admin = hasPermission([Permission.ADMIN], seerrUser?.permissions ?? 0);
  const { data: servers, isPending } = useQuery({
    queryKey: ["seerr", "arr-servers"],
    queryFn: async () => {
      const [radarr, sonarr] = await Promise.all([
        seerrApi!.arrServers("radarr"),
        seerrApi!.arrServers("sonarr"),
      ]);
      return { radarr, sonarr };
    },
    enabled: !!seerrApi && admin && focused,
    staleTime: ARR_SERVERS_STALE_MS,
  });
  const seerrUrl = seerrApi?.axios.defaults.baseURL ?? "";
  const queues = useQuery({
    queryKey: ["seerr", "arr-queues", seerrUrl],
    queryFn: async () => {
      const [movies, series] = await Promise.all([
        readQueues("radarr", servers!.radarr, seerrUrl),
        readQueues("sonarr", servers!.sonarr, seerrUrl),
      ]);
      return { movies: movies ?? null, series: series ?? null };
    },
    enabled: !!servers && focused,
    staleTime: 0,
    refetchInterval: ARR_QUEUE_REFRESH_MS,
  });
  return {
    movies: queues.data?.movies ?? undefined,
    series: queues.data?.series ?? undefined,
    // The first answer decides where the list comes from: without waiting for
    // it, Seerr's short one would show for a moment.
    settling:
      !!seerrApi &&
      admin &&
      ((isPending && !servers) || (!!servers && queues.isPending)),
    refetch: queues.refetch,
  };
};

/**
 * What Radarr and Sonarr are fetching and what is still waited for, asked
 * again while the page is on screen.
 *
 * Downloads come from two places: the user's own requests, and, for those who
 * may see what the library gains, every title Seerr tracks, which adds what was
 * asked for in Sonarr or Radarr itself. Seerr answers anyone else with a 403,
 * which the client would take for the end of the session.
 */
export const useSeerrDownloads = () => {
  const { seerrApi, seerrUser } = useSeerr();
  const focused = useIsFocused();
  const seesAll = canSeeRecentlyAdded(seerrUser?.permissions ?? 0);

  const query = useQuery({
    queryKey: ["seerr", "downloads", seesAll],
    queryFn: async () => {
      if (!seerrApi) throw new Error("Downloads asked for without Seerr");
      const [requests, ...tracked] = await Promise.all([
        seerrApi.requests({
          // Seerr's name for all that is not in the library yet.
          filter: "unavailable",
          take: SEERR_WAITING_REQUESTS_TAKE,
          sort: "added",
          skip: 0,
        }),
        ...(seesAll
          ? [
              seerrApi.trackedMedia("processing"),
              seerrApi.trackedMedia("partial"),
            ]
          : []),
      ]);
      return {
        requests: requests.results ?? [],
        media: tracked.flatMap(({ results }) => results ?? []),
      };
    },
    enabled: !!seerrApi && focused,
    staleTime: 0,
    refetchInterval: SEERR_DOWNLOAD_REFRESH_MS,
  });

  const { data } = query;
  const { movies, series, settling, refetch: refetchQueues } = useArrQueues();
  const titles = useMemo(() => {
    const fromSeerr = activeTitles([
      ...(data?.media ?? []),
      ...(data?.requests ?? []).flatMap(({ media }) => (media ? [media] : [])),
    ]);
    const seerrsOwn = (type: MediaType) =>
      fromSeerr.filter(({ mediaType }) => mediaType === type);
    return inOrder([
      ...(movies ?? seerrsOwn(MediaType.MOVIE)),
      ...(series ?? seerrsOwn(MediaType.TV)),
    ]);
  }, [data, movies, series]);
  const waiting = useMemo(() => {
    const downloading = new Set(titles.map(({ key }) => key));
    return waitingRequests(data?.requests ?? []).filter(
      ({ type, media }) => !downloading.has(`${type}-${media?.tmdbId}`),
    );
  }, [data, titles]);

  return {
    connected: !!seerrApi,
    active: useMemo(() => titles.filter((title) => !isStuck(title)), [titles]),
    stuck: useMemo(() => titles.filter(isStuck), [titles]),
    waiting,
    isLoading: query.isLoading || settling,
    // An answer already on screen stands through a failed refresh.
    failed: query.isError && !data,
    refetch: () => Promise.all([query.refetch(), refetchQueues()]),
  };
};

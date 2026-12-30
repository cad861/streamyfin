import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useMemo } from "react";
import {
  SEERR_DOWNLOAD_REFRESH_MS,
  SEERR_WAITING_REQUESTS_TAKE,
} from "@/constants/Seerr";
import { useSeerr } from "@/hooks/useSeerr";
import { activeTitles, waitingRequests } from "@/utils/seerr/downloads";
import { canSeeRecentlyAdded } from "@/utils/seerr/permissions";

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
  const active = useMemo(
    () =>
      activeTitles([
        ...(data?.media ?? []),
        ...(data?.requests ?? []).flatMap(({ media }) =>
          media ? [media] : [],
        ),
      ]),
    [data],
  );
  const waiting = useMemo(() => {
    const downloading = new Set(active.map(({ key }) => key));
    return waitingRequests(data?.requests ?? []).filter(
      ({ type, media }) => !downloading.has(`${type}-${media?.tmdbId}`),
    );
  }, [data, active]);

  return {
    connected: !!seerrApi,
    active,
    waiting,
    isLoading: query.isLoading,
    // An answer already on screen stands through a failed refresh.
    failed: query.isError && !data,
    refetch: query.refetch,
  };
};

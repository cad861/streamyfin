import { useQuery } from "@tanstack/react-query";
import { ARR_SERVERS_STALE_MS } from "@/constants/Seerr";
import { useSeerr } from "@/hooks/useSeerr";
import type { ArrTarget } from "@/utils/seerr/arrQueue";
import type { DownloadSource } from "@/utils/seerr/downloads";
import { hasPermission, Permission } from "@/utils/seerr/permissions";

/**
 * Radarr's and Sonarr's addresses and keys, which Seerr gives an administrator
 * only. They stay in memory: this family of queries is not written to disk.
 */
export const useArrServers = ({ enabled }: { enabled: boolean }) => {
  const { seerrApi, seerrUser } = useSeerr();
  const admin = hasPermission([Permission.ADMIN], seerrUser?.permissions ?? 0);
  const seerrUrl = seerrApi?.axios.defaults.baseURL ?? "";
  const { data: servers, isPending } = useQuery({
    queryKey: ["seerr", "arr-servers"],
    queryFn: async () => {
      const [radarr, sonarr] = await Promise.all([
        seerrApi!.arrServers("radarr"),
        seerrApi!.arrServers("sonarr"),
      ]);
      return { radarr, sonarr };
    },
    enabled: !!seerrApi && admin && enabled,
    staleTime: ARR_SERVERS_STALE_MS,
  });

  /** The server a download is on, to act on it there. */
  const targetOf = (source: DownloadSource): ArrTarget | undefined => {
    const server = servers?.[source.server].find(
      ({ id }) => id === source.serverId,
    );
    return server && { server, seerrUrl, source };
  };

  return { servers, isPending, admin, seerrUrl, targetOf };
};

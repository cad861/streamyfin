import type { BaseItemDto } from "@jellyfin/sdk/lib/generated-client/models";
import { getLibraryApi } from "@jellyfin/sdk/lib/utils/api";
import { useQueryClient } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert } from "react-native";
import { toast } from "sonner-native";
import useRouter from "@/hooks/useAppRouter";
import { useArrServers } from "@/hooks/useArrServers";
import { useSeerr } from "@/hooks/useSeerr";
import { useOfflineMode } from "@/providers/OfflineModeProvider";
import { apiAtom } from "@/utils/atoms/api";
import { formatFileSize } from "@/utils/audioPlayer/audioTechnicalInfo";
import { writeToLog } from "@/utils/log";
import {
  deleteServerCopy,
  findServerCopies,
  type ServerCopy,
} from "@/utils/seerr/serverDelete";

/**
 * Deletes a film or a series from the server's disks. Through Radarr or Sonarr
 * when they have it, which also stops them from fetching it again, then from
 * Jellyfin, which on its own does for a title neither of them knows.
 */
export const useDeleteFromServer = (item: BaseItemDto) => {
  const { t } = useTranslation();
  const router = useRouter();
  const api = useAtomValue(apiAtom);
  const queryClient = useQueryClient();
  const offline = useOfflineMode();
  const { seerrApi } = useSeerr();
  const movie = item.Type === "Movie";
  const deletable = (movie || item.Type === "Series") && !offline;
  const { servers, seerrUrl } = useArrServers({ enabled: deletable });
  const [busy, setBusy] = useState(false);

  const type = movie ? "radarr" : "sonarr";
  const known = servers?.[type] ?? [];
  const canDelete = deletable && (known.length > 0 || item.CanDelete === true);

  const fail = (e: unknown) => {
    writeToLog(
      "ERROR",
      `Could not delete from the server: ${e instanceof Error ? e.message : e}`,
    );
    toast.error(t("server_delete.failed"));
    setBusy(false);
  };

  const tmdbId = Number(item.ProviderIds?.Tmdb) || undefined;

  const run = async (copies: ServerCopy[]) => {
    setBusy(true);
    try {
      let downloadsGone = true;
      for (const copy of copies)
        downloadsGone = (await deleteServerCopy(copy)) && downloadsGone;
      if (item.CanDelete && api && item.Id)
        // With its files gone Jellyfin may have dropped it already.
        await getLibraryApi(api)
          .deleteItem({ itemId: item.Id })
          .catch((e: unknown) => {
            if (copies.length === 0) throw e;
          });
      // Seerr would go on calling it available, and refuse a new request.
      if (seerrApi && tmdbId)
        await (movie
          ? seerrApi.movieDetails(tmdbId)
          : seerrApi.tvDetails(tmdbId)
        )
          .then(async (details) => {
            const id = details?.mediaInfo?.id;
            if (id) await seerrApi.forgetMedia(id);
          })
          .catch(() => undefined);
      if (downloadsGone) toast.success(t("server_delete.done"));
      else toast.warning(t("server_delete.download_left"));
      router.back();
      queryClient.invalidateQueries();
    } catch (e) {
      fail(e);
    }
  };

  const ask = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const copies = await findServerCopies(type, known, seerrUrl, {
        tmdbId,
        tvdbId: Number(item.ProviderIds?.Tvdb) || undefined,
      });
      if (copies.length === 0 && !item.CanDelete) {
        toast.error(t("server_delete.not_allowed"));
        setBusy(false);
        return;
      }
      const size = formatFileSize(
        copies.reduce((sum, copy) => sum + copy.size, 0),
      );
      Alert.alert(
        t("server_delete.title", { name: item.Name }),
        size
          ? t("server_delete.message_with_size", { size })
          : t("server_delete.message"),
        [
          {
            text: t("common.cancel"),
            style: "cancel",
            onPress: () => setBusy(false),
          },
          {
            text: t("server_delete.confirm"),
            style: "destructive",
            onPress: () => void run(copies),
          },
        ],
        { cancelable: false },
      );
    } catch (e) {
      fail(e);
    }
  };

  return { canDelete, busy, ask };
};

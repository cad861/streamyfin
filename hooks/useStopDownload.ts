import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner-native";
import { useArrServers } from "@/hooks/useArrServers";
import { writeToLog } from "@/utils/log";
import { stopDownload } from "@/utils/seerr/arrQueue";
import type { DownloadSource } from "@/utils/seerr/downloads";

/** Stops a download and says how it went; with `another`, for the next best copy. */
export const useStopDownload = () => {
  const { t } = useTranslation();
  const { targetOf } = useArrServers({ enabled: true });
  const queryClient = useQueryClient();

  return async (source: DownloadSource, another: boolean) => {
    const target = targetOf(source);
    try {
      if (!target) throw new Error("The download's server is not known");
      await stopDownload(target, { another });
      toast.success(
        another ? t("requests.finding_another") : t("requests.stopped"),
      );
    } catch (e) {
      writeToLog(
        "ERROR",
        `Could not stop a download: ${e instanceof Error ? e.message : e}`,
      );
      toast.error(t("requests.stop_failed"));
    }
    queryClient.invalidateQueries({ queryKey: ["seerr", "arr-queues"] });
  };
};

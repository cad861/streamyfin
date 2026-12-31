import { useTranslation } from "react-i18next";
import { useStopDownload } from "@/hooks/useStopDownload";
import { useTVOptionModal } from "@/hooks/useTVOptionModal";
import type { DownloadSource } from "@/utils/seerr/downloads";

type Action = "keep" | "another" | "stop";

/**
 * The TV's menu on a download. The list of copies stays on the phone: here
 * Radarr or Sonarr picks the next one. It opens on the choice that does nothing.
 */
export const useTVDownloadActions = () => {
  const { t } = useTranslation();
  const { showOptions } = useTVOptionModal();
  const stop = useStopDownload();

  return (source: DownloadSource, title: string) =>
    showOptions<Action>({
      title,
      options: [
        { label: t("common.cancel"), value: "keep", selected: true },
        {
          label: t("requests.find_another"),
          value: "another",
          selected: false,
        },
        { label: t("requests.stop"), value: "stop", selected: false },
      ],
      onSelect: (action) => {
        if (action !== "keep") void stop(source, action === "another");
      },
    });
};

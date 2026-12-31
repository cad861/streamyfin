import { useTranslation } from "react-i18next";
import { Alert } from "react-native";
import { useActionSheet } from "@/hooks/useActionSheet";
import useRouter from "@/hooks/useAppRouter";
import { useStopDownload } from "@/hooks/useStopDownload";
import { canReplace } from "@/utils/seerr/arrQueue";
import type { DownloadSource } from "@/utils/seerr/downloads";

/**
 * The phone's menu on a download: another copy, chosen from a list or by Radarr
 * and Sonarr themselves, or none.
 */
export const useDownloadActions = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const { showActionSheetWithOptions } = useActionSheet();
  const stop = useStopDownload();

  const confirm = (source: DownloadSource, another: boolean) =>
    Alert.alert(
      another ? t("requests.find_another") : t("requests.stop_title"),
      t("requests.stop_message"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: another ? t("requests.replace") : t("requests.stop"),
          style: "destructive",
          onPress: () => void stop(source, another),
        },
      ],
    );

  return (source: DownloadSource, title: string) => {
    const actions = [
      ...(canReplace(source)
        ? [
            {
              label: t("requests.choose_another"),
              run: () =>
                router.push({
                  pathname: "/(auth)/(tabs)/(more)/requests/copies",
                  params: { source: JSON.stringify(source) },
                }),
            },
          ]
        : []),
      {
        label: t("requests.find_another"),
        run: () => confirm(source, true),
      },
      { label: t("requests.stop"), run: () => confirm(source, false) },
    ];
    showActionSheetWithOptions(
      {
        title,
        options: [...actions.map(({ label }) => label), t("common.cancel")],
        destructiveButtonIndex: actions.length - 1,
        cancelButtonIndex: actions.length,
      },
      (index) => {
        if (index !== undefined) actions[index]?.run();
      },
    );
  };
};

import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";
import { Text } from "@/components/common/Text";
import { Loader } from "@/components/Loader";
import { TVDownloadCard } from "@/components/requests/TVDownloadCard";
import { TVSeerrRow } from "@/components/seerr/discover/TVSeerrRow";
import { TVRequestCard } from "@/components/seerr/tv/TVRequestCard";
import { Colors } from "@/constants/Colors";
import { getTVContentTop, useScaledTVSizes } from "@/constants/TVSizes";
import { useScaledTVTypography } from "@/constants/TVTypography";
import { useSafeAreaInsets } from "@/hooks/useSafeAreaInsets";
import { useSeerrDownloads } from "@/hooks/useSeerrDownloads";

/**
 * The Requests tab: what Radarr and Sonarr are downloading, then what is still
 * waited for. A tab root, so nothing in it asks for the focus.
 */
export const TVRequestsPage: React.FC = () => {
  const { t } = useTranslation();
  const typography = useScaledTVTypography();
  const sizes = useScaledTVSizes();
  const insets = useSafeAreaInsets();
  const { connected, active, stuck, waiting, isLoading, failed } =
    useSeerrDownloads();

  if (active.length + waiting.length + stuck.length === 0) {
    const message = !connected
      ? t("requests.not_connected")
      : failed
        ? t("requests.failed")
        : t("requests.nothing");
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          paddingHorizontal: sizes.padding.horizontal,
        }}
      >
        {isLoading ? (
          <Loader />
        ) : (
          <Text
            style={{
              fontSize: typography.body,
              color: Colors.foregroundMuted,
              textAlign: "center",
            }}
          >
            {message}
          </Text>
        )}
      </View>
    );
  }

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        paddingTop: getTVContentTop(insets.top),
        paddingBottom: sizes.padding.horizontal,
      }}
    >
      {[...active, ...stuck].some(({ lines }) =>
        lines.some(({ source }) => source),
      ) && (
        <Text
          style={{
            fontSize: typography.callout,
            color: Colors.foregroundMuted,
            paddingHorizontal: sizes.padding.horizontal,
            paddingBottom: sizes.padding.horizontal / 3,
          }}
        >
          {t("requests.manage_hint_tv")}
        </Text>
      )}
      {active.length > 0 && (
        <TVSeerrRow
          title={t("requests.downloading")}
          data={active}
          keyExtractor={({ key }) => key}
          renderItem={(download) => <TVDownloadCard download={download} />}
        />
      )}
      {waiting.length > 0 && (
        <TVSeerrRow
          title={t("requests.waiting")}
          data={waiting}
          keyExtractor={({ id }) => String(id)}
          renderItem={(request) => <TVRequestCard request={request} />}
        />
      )}
      {stuck.length > 0 && (
        <TVSeerrRow
          title={t("requests.stuck")}
          data={stuck}
          keyExtractor={({ key }) => key}
          renderItem={(download) => <TVDownloadCard download={download} />}
        />
      )}
    </ScrollView>
  );
};

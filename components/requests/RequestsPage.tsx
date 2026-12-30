import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Platform, RefreshControl, SectionList, View } from "react-native";
import { Text } from "@/components/common/Text";
import { Loader } from "@/components/Loader";
import { DownloadRow } from "@/components/requests/DownloadRow";
import { WaitingRow } from "@/components/requests/WaitingRow";
import { useSafeAreaInsets } from "@/hooks/useSafeAreaInsets";
import { useSeerrDownloads } from "@/hooks/useSeerrDownloads";
import type { ActiveTitle } from "@/utils/seerr/downloads";
import type { MediaRequest } from "@/utils/seerr/types";

type Row =
  | { kind: "download"; key: string; title: ActiveTitle }
  | { kind: "waiting"; key: string; request: MediaRequest };

const Message: React.FC<{ text: string }> = ({ text }) => (
  <View className='py-24 px-8 items-center'>
    <Text className='text-foreground-muted text-center'>{text}</Text>
  </View>
);

/**
 * What is on its way to the library, in one list: the downloads of Radarr and
 * Sonarr as they move, then the requests nothing was found for yet.
 */
export const RequestsPage: React.FC = () => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { connected, active, stuck, waiting, isLoading, failed, refetch } =
    useSeerrDownloads();
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    await refetch();
    setRefreshing(false);
  };

  const rowsOf = (titles: ActiveTitle[]): Row[] =>
    titles.map((title) => ({ kind: "download", key: title.key, title }));
  const requests: Row[] = waiting.map((request) => ({
    kind: "waiting",
    key: `request-${request.id}`,
    request,
  }));
  const sections = [
    { title: t("requests.downloading"), data: rowsOf(active) },
    { title: t("requests.waiting"), data: requests },
    { title: t("requests.stuck"), data: rowsOf(stuck) },
  ].filter(({ data }) => data.length > 0);

  const empty = () => {
    if (!connected) return <Message text={t("requests.not_connected")} />;
    if (failed) return <Message text={t("requests.failed")} />;
    if (isLoading)
      return (
        <View className='py-24 items-center'>
          <Loader />
        </View>
      );
    return <Message text={t("requests.nothing")} />;
  };

  return (
    <SectionList
      sections={sections}
      keyExtractor={({ key }) => key}
      contentInsetAdjustmentBehavior='automatic'
      stickySectionHeadersEnabled={false}
      refreshControl={
        connected ? (
          <RefreshControl refreshing={refreshing} onRefresh={refresh} />
        ) : undefined
      }
      contentContainerStyle={{
        paddingTop: Platform.OS === "android" ? 10 : 0,
        paddingLeft: insets.left + 16,
        paddingRight: insets.right + 16,
        paddingBottom: 16,
      }}
      renderSectionHeader={({ section }) => (
        <Text className='text-lg font-bold pt-4 pb-2'>{section.title}</Text>
      )}
      renderItem={({ item }) =>
        item.kind === "download" ? (
          <DownloadRow download={item.title} />
        ) : (
          <WaitingRow request={item.request} />
        )
      }
      ListEmptyComponent={empty()}
    />
  );
};

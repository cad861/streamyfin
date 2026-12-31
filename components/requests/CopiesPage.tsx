import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, FlatList, Platform, Pressable, View } from "react-native";
import { toast } from "sonner-native";
import { Text } from "@/components/common/Text";
import { Loader } from "@/components/Loader";
import useRouter from "@/hooks/useAppRouter";
import { useArrServers } from "@/hooks/useArrServers";
import { useSafeAreaInsets } from "@/hooks/useSafeAreaInsets";
import { formatFileSize } from "@/utils/audioPlayer/audioTechnicalInfo";
import { writeToLog } from "@/utils/log";
import {
  type ArrRelease,
  findReleases,
  replaceDownload,
} from "@/utils/seerr/arrQueue";
import type { DownloadSource } from "@/utils/seerr/downloads";

const keyOf = ({ indexerId, guid }: ArrRelease) => `${indexerId}-${guid}`;

/** The copies the indexers have of what is downloading, to swap it for one. */
export const CopiesPage: React.FC = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ source: string }>();
  const source = useMemo(
    () => JSON.parse(params.source) as DownloadSource,
    [params.source],
  );
  const { servers, targetOf } = useArrServers({ enabled: true });
  const [replacing, setReplacing] = useState(false);

  const { data, isError } = useQuery({
    queryKey: ["seerr", "arr-releases", params.source],
    queryFn: ({ signal }) => {
      const target = targetOf(source);
      if (!target) throw new Error("The download's server is not known");
      return findReleases(target, signal);
    },
    enabled: !!servers,
    // A search is slow and counts against the indexers' limits: once is enough.
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false,
  });

  const replace = async (release: ArrRelease) => {
    const target = targetOf(source);
    if (!target) return;
    setReplacing(true);
    try {
      await replaceDownload(target, release);
      toast.success(t("requests.replaced"));
      queryClient.invalidateQueries({ queryKey: ["seerr", "arr-queues"] });
      router.back();
    } catch (e) {
      writeToLog(
        "ERROR",
        `Could not replace a download: ${e instanceof Error ? e.message : e}`,
      );
      toast.error(t("requests.replace_failed"));
      setReplacing(false);
    }
  };

  const confirm = (release: ArrRelease) =>
    Alert.alert(t("requests.replace_title"), t("requests.replace_message"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("requests.replace"),
        style: "destructive",
        onPress: () => void replace(release),
      },
    ]);

  const message = isError
    ? t("requests.copies_failed")
    : data
      ? t("requests.no_copies")
      : t("requests.searching_copies");

  return (
    <FlatList
      data={replacing ? [] : data}
      keyExtractor={keyOf}
      contentInsetAdjustmentBehavior='automatic'
      contentContainerStyle={{
        paddingTop: Platform.OS === "android" ? 10 : 0,
        paddingLeft: insets.left + 16,
        paddingRight: insets.right + 16,
        paddingBottom: 16,
      }}
      renderItem={({ item }) => (
        <Pressable
          onPress={() => confirm(item)}
          accessibilityRole='button'
          className='bg-surface rounded-xl p-3 mb-3'
        >
          <Text className='font-bold text-base'>
            {[
              item.quality?.quality?.name,
              formatFileSize(item.size),
              item.seeders === undefined
                ? undefined
                : t("requests.seeders", { count: item.seeders }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          <Text numberOfLines={2} className='text-xs text-foreground-muted'>
            {item.title}
          </Text>
          {!!item.rejections?.length && (
            <Text
              numberOfLines={2}
              className='text-xs text-foreground-disabled mt-1'
            >
              {item.rejections.join(" · ")}
            </Text>
          )}
        </Pressable>
      )}
      ListEmptyComponent={
        <View className='py-24 px-8 items-center'>
          {(replacing || (!data && !isError)) && <Loader />}
          {!replacing && (
            <Text className='text-foreground-muted text-center mt-4'>
              {message}
            </Text>
          )}
        </View>
      }
    />
  );
};

import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import { HeaderIcon } from "@/components/common/HeaderIcon";
import { TouchableSeerrRouter } from "@/components/common/SeerrItemRouter";
import { Text } from "@/components/common/Text";
import {
  RequestRow,
  RequestRowPlaceholder,
} from "@/components/requests/RequestRow";
import { SEERR_DOWNLOAD_LINES } from "@/constants/Seerr";
import { useDownloadActions } from "@/hooks/useDownloadActions";
import { useDownloadCard } from "@/hooks/useDownloadCard";
import type { ActiveTitle } from "@/utils/seerr/downloads";

/** A title being downloaded, a bar for each of its downloads. */
export const DownloadRow: React.FC<{ download: ActiveTitle }> = ({
  download,
}) => {
  const { t } = useTranslation();
  const manage = useDownloadActions();
  const { details, canRequest, title, year, posterSrc, lines, moreText } =
    useDownloadCard(download, SEERR_DOWNLOAD_LINES);
  if (!title) return <RequestRowPlaceholder />;

  return (
    <TouchableSeerrRouter
      result={details}
      mediaTitle={title}
      releaseYear={year}
      canRequest={canRequest}
      posterSrc={posterSrc}
      mediaType={download.mediaType}
    >
      <RequestRow title={title} year={year} posterSrc={posterSrc}>
        {lines.map(({ id, label, progress, moving, source }) => (
          <View key={id} className='mt-2'>
            <View className='flex-row items-center justify-between mb-1'>
              <Text
                numberOfLines={1}
                className='flex-1 text-xs text-foreground-muted'
              >
                {label}
              </Text>
              <Text className='text-xs text-foreground-muted pl-2'>
                {`${progress}%`}
              </Text>
              {source && (
                <Pressable
                  onPress={() => manage(source, title)}
                  hitSlop={12}
                  accessibilityRole='button'
                  accessibilityLabel={t("requests.manage")}
                  className='pl-3'
                >
                  <HeaderIcon name='more' size={16} />
                </Pressable>
              )}
            </View>
            <View className='h-1 rounded-full bg-surface-high overflow-hidden'>
              <View
                className={
                  moving ? "h-full bg-primary" : "h-full bg-foreground-disabled"
                }
                style={{ width: `${progress}%` }}
              />
            </View>
          </View>
        ))}
        {moreText && (
          <Text className='text-xs text-foreground-muted mt-2'>{moreText}</Text>
        )}
      </RequestRow>
    </TouchableSeerrRouter>
  );
};

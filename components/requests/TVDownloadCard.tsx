import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet, View } from "react-native";
import { Image } from "@/components/common/ServerImage";
import { Text } from "@/components/common/Text";
import { TVFocusablePoster } from "@/components/tv/TVFocusablePoster";
import { Colors, SeerrCardColors } from "@/constants/Colors";
import {
  SEERR_TV_DOWNLOAD_LINES,
  SEERR_TV_REQUEST_CARD_POSTER,
  SEERR_TV_REQUEST_CARD_WIDTH,
} from "@/constants/Seerr";
import { useScaledTVTypography } from "@/constants/TVTypography";
import useRouter from "@/hooks/useAppRouter";
import { useDownloadCard } from "@/hooks/useDownloadCard";
import { useTVDownloadActions } from "@/hooks/useTVDownloadActions";
import { scaleSize } from "@/utils/scaleSize";
import type { ActiveTitle } from "@/utils/seerr/downloads";

const PADDING = 24;

/** A title being downloaded, at the size and look of the TV's request card. */
export const TVDownloadCard: React.FC<{ download: ActiveTitle }> = ({
  download,
}) => {
  const router = useRouter();
  const manage = useTVDownloadActions();
  const typography = useScaledTVTypography();
  const { details, title, posterSrc, backdropSrc, lines, moreText } =
    useDownloadCard(download, SEERR_TV_DOWNLOAD_LINES);

  const poster = {
    width: scaleSize(SEERR_TV_REQUEST_CARD_POSTER.width),
    height: scaleSize(SEERR_TV_REQUEST_CARD_POSTER.height),
  };
  const padding = scaleSize(PADDING);
  const card = {
    width: scaleSize(SEERR_TV_REQUEST_CARD_WIDTH),
    height: poster.height + 2 * padding,
    padding,
    borderRadius: scaleSize(20),
    backgroundColor: SeerrCardColors.surface,
    overflow: "hidden" as const,
  };
  const small = {
    fontSize: typography.callout * 0.8,
    color: SeerrCardColors.requester,
  };

  if (!title) return <View style={card} />;

  // Held, the card acts on what moves first, the one on top.
  const source = lines.find((line) => line.source)?.source;
  // The card has the height of a poster: two bars at most, the rest counted.
  const single = lines.length === 1;
  return (
    <TVFocusablePoster
      onPress={() => {
        if (!details) return;
        router.push({
          pathname: "/(auth)/(tabs)/(search)/seerr/page",
          params: { id: String(details.id), mediaType: download.mediaType },
        });
      }}
      onLongPress={source && (() => manage(source, title))}
    >
      <View style={card}>
        {!!backdropSrc && (
          <View style={StyleSheet.absoluteFill}>
            <Image
              source={{ uri: backdropSrc }}
              cachePolicy='memory-disk'
              contentFit='cover'
              style={{ width: "100%", height: "100%" }}
            />
            <LinearGradient
              colors={[SeerrCardColors.fadeFrom, SeerrCardColors.fadeTo]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={StyleSheet.absoluteFill}
            />
          </View>
        )}
        <View style={{ flexDirection: "row", flex: 1 }}>
          <View
            style={{
              flex: 1,
              minWidth: 0,
              paddingRight: scaleSize(16),
              justifyContent: "center",
              gap: scaleSize(single ? 12 : 6),
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                fontSize: typography.heading,
                fontWeight: "bold",
                color: Colors.white,
              }}
            >
              {title}
            </Text>
            {lines.map(({ id, label, progress, moving }) => (
              <View key={id} style={{ gap: scaleSize(4) }}>
                <View style={{ flexDirection: "row" }}>
                  <Text numberOfLines={1} style={[small, { flex: 1 }]}>
                    {label}
                  </Text>
                  <Text style={small}>{`${progress}%`}</Text>
                </View>
                <View
                  style={{
                    height: scaleSize(6),
                    borderRadius: scaleSize(3),
                    backgroundColor: Colors.white20,
                    overflow: "hidden",
                  }}
                >
                  <View
                    style={{
                      width: `${progress}%`,
                      height: "100%",
                      backgroundColor: moving ? Colors.white : Colors.white50,
                    }}
                  />
                </View>
              </View>
            ))}
            {moreText && <Text style={small}>{moreText}</Text>}
          </View>
          <Image
            source={{ uri: posterSrc }}
            cachePolicy='memory-disk'
            contentFit='cover'
            style={{ ...poster, borderRadius: scaleSize(10) }}
          />
        </View>
      </View>
    </TVFocusablePoster>
  );
};

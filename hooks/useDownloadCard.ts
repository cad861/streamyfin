import { useTranslation } from "react-i18next";
import { SEERR_CARD_BACKDROP_SIZE } from "@/constants/Seerr";
import { useSeerr } from "@/hooks/useSeerr";
import { useSeerrCanRequest } from "@/hooks/useSeerrCanRequest";
import { useSeerrTitleDetails } from "@/hooks/useSeerrDiscoverData";
import {
  type ActiveTitle,
  type DownloadLine,
  type DownloadState,
  episodesLabel,
} from "@/utils/seerr/downloads";
import { msToTicks, runtimeTicksToMinutes } from "@/utils/time";

const MINUTE_MS = 60_000;

/** What a title being downloaded shows, for the phone's row and the TV's card. */
export const useDownloadCard = (
  { mediaType, tmdbId, name, lines }: ActiveTitle,
  shown: number,
) => {
  const { t } = useTranslation();
  const { seerrApi, getTitle, getYear } = useSeerr();
  const { data: details } = useSeerrTitleDetails(seerrApi, mediaType, tmdbId);
  const [canRequest] = useSeerrCanRequest(details);

  // Written out rather than built, so each key reads as used.
  const stateText: Record<DownloadState, string> = {
    downloading: t("requests.state.downloading"),
    queued: t("requests.state.queued"),
    paused: t("requests.state.paused"),
    importing: t("requests.state.importing"),
    attention: t("requests.state.attention"),
  };

  // The time left while it moves, the reason when it does not.
  const status = ({ state, completesAt, reason }: DownloadLine): string => {
    if (state === "attention" && reason) return reason;
    if (state !== "downloading" || completesAt === undefined)
      return stateText[state];
    // Seerr reads the queue once a minute: an end just past is a minute away.
    const left = Math.max(MINUTE_MS, completesAt - Date.now());
    return t("requests.time_left", {
      time: runtimeTicksToMinutes(msToTicks(left)),
    });
  };

  const hidden = lines.length - shown;
  return {
    details,
    canRequest,
    title: (details && getTitle(details)) || name,
    year: getYear(details),
    posterSrc:
      seerrApi?.imageProxy(details?.posterPath, "w300_and_h450_face") ?? "",
    backdropSrc: details?.backdropPath
      ? seerrApi?.imageProxy(details.backdropPath, SEERR_CARD_BACKDROP_SIZE)
      : undefined,
    lines: lines.slice(0, shown).map((line) => ({
      id: line.id,
      progress: line.progress,
      source: line.source,
      moving: line.state === "downloading" || line.state === "importing",
      label: [episodesLabel(line.episodes), status(line)]
        .filter(Boolean)
        .join(" · "),
    })),
    moreText:
      hidden > 0 ? t("requests.more_downloads", { count: hidden }) : undefined,
  };
};

import { TouchableSeerrRouter } from "@/components/common/SeerrItemRouter";
import { Text } from "@/components/common/Text";
import {
  RequestRow,
  RequestRowPlaceholder,
} from "@/components/requests/RequestRow";
import { useSeerrRequestCard } from "@/hooks/useSeerrRequestCard";
import type { MediaRequest } from "@/utils/seerr/types";

/** A request nothing is being downloaded for: what holds it, and who asked. */
export const WaitingRow: React.FC<{ request: MediaRequest }> = ({
  request,
}) => {
  const {
    details,
    current,
    mediaType,
    canRequest,
    badge,
    badgeText,
    showRequester,
    title,
    year,
    posterSrc,
  } = useSeerrRequestCard(request);
  if (!details) return <RequestRowPlaceholder />;

  const line = [
    badge && badgeText[badge.label],
    showRequester && current.requestedBy?.displayName,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <TouchableSeerrRouter
      result={details}
      mediaTitle={title}
      releaseYear={year}
      canRequest={canRequest}
      posterSrc={posterSrc}
      mediaType={mediaType}
    >
      <RequestRow title={title} year={year} posterSrc={posterSrc}>
        <Text className='text-xs text-foreground-muted mt-1'>{line}</Text>
      </RequestRow>
    </TouchableSeerrRouter>
  );
};

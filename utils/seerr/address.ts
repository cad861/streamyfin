/** The port Seerr listens on unless told otherwise. */
const SEERR_PORT = "5055";

/**
 * Where Seerr most likely is: beside a Jellyfin reached by its own port, on
 * the same machine. Typing an address with a remote takes a minute, and this
 * saves it. Nothing for a Jellyfin behind a name of its own, whose Seerr has
 * another name.
 */
export const guessSeerrUrl = (jellyfinUrl: string | undefined): string => {
  const [, origin] =
    /^(https?:\/\/(?:\[[^\]]+\]|[^/:]+)):\d+(?:\/|$)/i.exec(
      jellyfinUrl ?? "",
    ) ?? [];
  return origin ? `${origin}:${SEERR_PORT}` : "";
};

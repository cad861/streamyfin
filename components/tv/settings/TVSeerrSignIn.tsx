import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { RowNotice } from "@/components/settings/rows/RowFrame";
import { useSeerr } from "@/hooks/useSeerr";
import {
  type SeerrSignInProblem,
  useSeerrSignIn,
} from "@/hooks/useSeerrSignIn";
import { apiAtom, userAtom } from "@/utils/atoms/api";
import { useSettings } from "@/utils/atoms/settings";
import { guessSeerrUrl } from "@/utils/seerr/address";
import type { TVRowPlacement } from "./rows/settingRowProps";
import { TVActionRow } from "./rows/TVActionRow";
import { TVInfoRow } from "./rows/TVInfoRow";
import { TVTextRow } from "./rows/TVTextRow";

const look = (id: string, title: string, description?: string) => ({
  rowTestID: `setting-row-${id}`,
  testID: `setting-${id}`,
  title,
  description,
  dimmed: false,
  canOpen: true,
});

/**
 * Seerr's address and sign-in on the TV. The address is filled in with the
 * likely one, so that most often a single press connects; the password shows
 * only once Quick Connect did not do. Spec: TVSeerrSignIn.test.tsx.
 */
export const TVSeerrSignIn = ({ about, preferred }: TVRowPlacement) => {
  const { t } = useTranslation();
  const api = useAtomValue(apiAtom);
  const user = useAtomValue(userAtom);
  const { settings } = useSettings();
  const { seerrUser, clearAllSeerrData } = useSeerr();
  const { signIn, busy, problem } = useSeerrSignIn();
  const [typed, setTyped] = useState<string>();
  const [password, setPassword] = useState("");
  const [askPassword, setAskPassword] = useState(false);
  // Stays through the next attempt, or the field would go while it runs.
  if (problem && problem !== "unreachable" && !askPassword)
    setAskPassword(true);

  const address =
    typed ?? (settings?.seerrServerUrl || guessSeerrUrl(api?.basePath));
  const texts: Record<SeerrSignInProblem, string> = {
    unreachable: t("home.settings.plugins.seerr.tv_unreachable"),
    "password-needed": t("home.settings.plugins.seerr.tv_password_needed"),
    refused: t("seerr.failed_to_login"),
  };
  const notice: RowNotice | undefined =
    problem && !busy ? { text: texts[problem], locked: false } : undefined;
  const connected = !!seerrUser;
  const action = connected
    ? t("home.settings.plugins.seerr.reset_seerr_config_button")
    : t("home.settings.plugins.seerr.tv_connect");

  return (
    <>
      {connected ? (
        <TVInfoRow
          id='seerr-account'
          title={t("home.settings.plugins.seerr.tv_connected")}
          value={seerrUser.displayName ?? user?.Name ?? ""}
          about={about}
          preferred={preferred}
        />
      ) : (
        <TVTextRow
          look={look(
            "seerr-address",
            t("home.settings.plugins.seerr.server_url"),
            t("home.settings.plugins.seerr.server_url_hint"),
          )}
          value={address}
          secret={false}
          keyboardType='url'
          about={about}
          preferred={preferred}
          onChange={setTyped}
        />
      )}
      {!connected && askPassword && (
        <TVTextRow
          look={look(
            "seerr-password",
            t("home.settings.plugins.seerr.password"),
            t("home.settings.plugins.seerr.password_placeholder", {
              username: user?.Name,
            }),
          )}
          value={password}
          secret
          about={about}
          onChange={setPassword}
        />
      )}
      {/* One row for both, so that it keeps the focus once connected. */}
      <TVActionRow
        key='action'
        id='seerr-connect'
        title={action}
        panel={{
          title: action,
          about,
          notice,
          description: connected
            ? undefined
            : t("home.settings.plugins.seerr.tv_connect_hint"),
        }}
        busy={busy}
        onPress={() => {
          if (!connected) {
            signIn(address, password);
            return;
          }
          setTyped(undefined);
          setPassword("");
          setAskPassword(false);
          void clearAllSeerrData();
        }}
      />
    </>
  );
};

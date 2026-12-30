import { useAtomValue } from "jotai";
import { useCallback, useState } from "react";
import { useIntegrationHeaders } from "@/hooks/useIntegrationHeaders";
import { SeerrApi, useSeerr } from "@/hooks/useSeerr";
import { apiAtom, userAtom } from "@/utils/atoms/api";
import { useSettings } from "@/utils/atoms/settings";
import { writeToLog } from "@/utils/log";
import { signInWithQuickConnect } from "@/utils/seerrQuickConnect";
import { seerrProbe } from "@/utils/serverUrl/probes/seerr";
import { resolveServerUrl } from "@/utils/serverUrl/resolve";
import { store } from "@/utils/store";

export type SeerrSignInProblem =
  /** No Seerr answers at the address. */
  | "unreachable"
  /** Quick Connect did not sign in, and no password was given yet. */
  | "password-needed"
  /** The password was refused. */
  | "refused";

/**
 * Signs the Jellyfin user in to Seerr from an address, for the TV: Quick
 * Connect first, which asks for nothing, then the password once it is given.
 * The phone's form (components/settings/Seerr.tsx) also takes an API key.
 */
export const useSeerrSignIn = () => {
  const api = useAtomValue(apiAtom);
  const user = useAtomValue(userAtom);
  const { setSeerrUser } = useSeerr();
  const { updateSettings } = useSettings();
  const { resolveOptions, askBeforeTrial } = useIntegrationHeaders("seerr");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<SeerrSignInProblem>();

  const attempt = useCallback(
    async (
      typed: string,
      password: string | undefined,
    ): Promise<SeerrSignInProblem | undefined> => {
      if (!api || !user?.Id || !user.Name) return "unreachable";
      const { Id: startedFor, Name: username } = user;
      // An account that has left meanwhile must not sign the next one in.
      const stillCurrent = () => store.get(userAtom)?.Id === startedFor;

      const resolved = await resolveServerUrl(
        typed,
        seerrProbe,
        resolveOptions,
      );
      if (!resolved.ok) return "unreachable";

      const seerr = new SeerrApi(
        resolved.url,
        resolveOptions.headers?.(resolved.url),
        undefined,
        stillCurrent,
      );
      let signedIn = await signInWithQuickConnect(seerr, api, stillCurrent);
      if (!signedIn) {
        // An empty password sent to Jellyfin counts as a failed login there.
        if (!password) return "password-needed";
        try {
          signedIn = await seerr.login(username, password);
        } catch (e) {
          writeToLog(
            "WARN",
            `Seerr sign-in failed: ${e instanceof Error ? e.message : e}`,
          );
          return "refused";
        }
      }
      if (!stillCurrent()) return undefined;
      // The address first: the client is built on both.
      updateSettings({ seerrServerUrl: resolved.url });
      setSeerrUser(signedIn);
      return undefined;
    },
    [api, user, resolveOptions, updateSettings, setSeerrUser],
  );

  const signIn = useCallback(
    (typed: string, password?: string) =>
      askBeforeTrial({
        typed,
        proceed: async () => {
          setBusy(true);
          setProblem(undefined);
          setProblem(await attempt(typed, password));
          setBusy(false);
        },
      }),
    [askBeforeTrial, attempt],
  );

  return { signIn, busy, problem };
};

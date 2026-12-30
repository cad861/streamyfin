import { guessSeerrUrl } from "./address";

describe("guessSeerrUrl", () => {
  test.each([
    ["http://192.168.1.10:8096", "http://192.168.1.10:5055"],
    ["http://192.168.1.10:8096/jellyfin", "http://192.168.1.10:5055"],
    ["http://[fd00::1]:8096", "http://[fd00::1]:5055"],
  ])("puts the Seerr of %s at %s", (jellyfin, seerr) => {
    expect(guessSeerrUrl(jellyfin)).toBe(seerr);
  });

  test("guesses nothing for a server behind a name of its own", () => {
    expect(guessSeerrUrl("https://jellyfin.example.com")).toBe("");
    expect(guessSeerrUrl(undefined)).toBe("");
  });
});

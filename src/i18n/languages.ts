// Codes a device can report for a language whose locale file has another name.
const ALIASES: Record<string, string> = { nb: "no", nn: "no", fil: "tl", in: "id" };

/** The first of the device's languages (in the user's order) that has a locale file, else English. */
export const pickLanguage = (deviceLanguages: (string | null | undefined)[], supported: string[]) => {
  for (const code of deviceLanguages) {
    const language = (code || "").toLowerCase().split(/[-_]/)[0];
    const match = ALIASES[language] || language;
    if (supported.includes(match)) return match;
  }
  return "en";
};

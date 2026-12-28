/** Which language the game speaks. What players write stays as it is: everyone plays in the same world. */

/** `code` names the folder in source/client/translation, `locale` rules dates and numbers. */
export const LANGUAGES = [
  { code: "en", name: "English", locale: "en-GB" },
  { code: "zh", name: "中文", locale: "zh-CN" },
  { code: "hi", name: "हिन्दी", locale: "hi-IN" },
  { code: "es", name: "Español", locale: "es-ES" },
  { code: "ar", name: "العربية", locale: "ar" },
  { code: "fr", name: "Français", locale: "fr-FR" },
  { code: "de", name: "Deutsch", locale: "de-DE" },
  { code: "ru", name: "Русский", locale: "ru-RU" },
  { code: "ja", name: "日本語", locale: "ja-JP" },
  { code: "ko", name: "한국어", locale: "ko-KR" },
] as const satisfies { code: string; name: string; locale: string }[];
type Language = (typeof LANGUAGES)[number];
export type LanguageCode = Language["code"];

const STORAGE_KEY = "language";
const languageOf = (tag: string | null) => LANGUAGES.find(({ code }) => tag?.toLowerCase().split("-")[0] === code);

/** The player's choice, else the first language of the browser that the game speaks, else English. */
export function chooseLanguage(saved: string | null, preferred: readonly string[]): Language {
  for (const tag of [saved, ...preferred]) {
    const language = languageOf(tag);
    if (language) return language;
  }
  return LANGUAGES[0];
}

const readChoice = () => {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null; // storage refused by the browser, or absent in tests
  }
};
export const language = chooseLanguage(readChoice(), globalThis.navigator?.languages ?? []);

/** The page starts again, so that no text of the previous language is left. */
export function changeLanguage(code: LanguageCode) {
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    return; // storage refused: the browser's language stays
  }
  location.reload();
}

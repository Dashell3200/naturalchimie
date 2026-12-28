/** The game's texts in French, as the browser of a French player shows them. */
Object.defineProperty(navigator, "languages", { value: ["fr"], configurable: true });
const { loadTexts, told } = await import("../source/client/src/core/i18n.tsx");
await loadTexts("fr");

export const french = told;

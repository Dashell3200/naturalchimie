import "./style.css";
import { createRoot } from "react-dom/client";
import { loadTexts } from "./core/i18n.tsx";
import { language } from "./core/language.ts";

document.documentElement.lang = language.code;
const root = createRoot(document.getElementById("root")!);
try {
  await loadTexts();
  // Loaded once the texts are there, since some modules read them right away.
  const { App } = await import("./App.tsx");
  root.render(<App />);
} catch (error) {
  // A file did not arrive, maybe one with the texts: only a sign that needs none can be shown.
  console.error(error);
  root.render(<main><button aria-label="Reload" onClick={() => location.reload()}>↻</button></main>);
}

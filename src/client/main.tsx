import "./style.css";
import { createRoot } from "react-dom/client";
import { loadTexts } from "./i18n.tsx";
import { language } from "./language.ts";

document.documentElement.lang = language.code;
await loadTexts();
// Loaded once the texts are there, since some modules read them right away.
const { App } = await import("./App.tsx");
createRoot(document.getElementById("root")!).render(<App />);

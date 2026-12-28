import { parseCondition } from "./conditions.ts";
import { readData } from "./items.ts";
import { questById, type QuestGoal } from "./questSteps.ts";
import type { School } from "./schools.ts";
import type { Quantities } from "../quantities.ts";

/** Une réplique d'un personnage, et ce qui se passe quand on l'entend. */
type Phase = {
  text: string;
  /** Texte de narration : personne ne parle. */
  narration?: boolean;
  /** Expression du personnage, ou « personnage:expression » quand un autre prend la parole. */
  frame?: string;
  /** Réponses du joueur, ou répliques qui suivent directement. Sans suite, le dialogue est terminé. */
  next?: string[];
  /** Le dialogue se termine mal : la quête n'avance pas. */
  failed?: boolean;
  /** Personnage dont les quêtes sont proposées. */
  quests?: string;
  go?: string;
  give?: Quantities;
  take?: Quantities;
  questGive?: Quantities;
  questTake?: Quantities;
  effects?: string[];
  noEffects?: string[];
  collection?: string;
  noCollection?: string;
  recipe?: string;
  gold?: number;
  reputation?: { school: School; amount: number };
};
type Link<C> = { text: string; condition?: C; to?: string; go?: string };
type RawDialog = {
  id: string;
  place: string | null;
  name: string;
  /** Nom du dessin du personnage dans l'archive. */
  look: string;
  kind: "open" | "quest" | "cauldron";
  condition: string | null;
  /** S'ouvre tout seul quand le joueur arrive. */
  auto: boolean;
  phases: Record<string, Phase>;
  links: Record<string, Link<string>>;
};

export const people = readData<{ id: string; name: string; look: string; place: string }[]>("people");
/** L'archive ne nomme que ceux qui donnent des quêtes. Les autres portaient en titre le nom de travail du dialogue. */
const OTHERS: [look: string, name: string][] = [
  ["apsellfbg", "La pépite dorée"], ["apsnow", "Bonhomme de neige"], ["cadkeeper2", "Gardien des chaudrons"], ["cadkeeper3", "Gardien des chaudrons"], ["gmjard", "Le jardinier fantôme"],
  ["guchx", "Chouettex"], ["gucup", "Commissaire de la Coupe"], ["gutroc", "Le Troc Trotteur"], ["guchxemp", "Guichet Chouettex"], ["gudkeeper", "Gardien du donjon"], ["gujoura", "Journaliste"], ["gurabbit", "Lapin"], ["gurat", "Rat"], ["guhair", "Oscar Surtouffe"],
  ["gusellagora", "La potion joyeuse"], ["jzarcheo", "Archéologue"], ["jzlesee", "Lésée Torniche"], ["jzmonster", "Monstre gardien"], ["jzmysta", "Contact louche"],
  ["jzpoumb", "Souvenirs du POUM"], ["jzrhesus", "Rhésus"], ["jzylas", "Ylasse"], ["skdaft", "Arun & Daworld"], ["kat", "Katarina"], ["sksellmedi", "Super Supérette"],
];
const personByLook = new Map([...OTHERS, ...people.map((p): [string, string] => [p.look, p.name])]);

/** Dessins disponibles : pour chaque personnage, l'image de chaque expression. */
const faces = readData<Record<string, Record<string, string>>>("faces");
/** Image d'un personnage dans `public/people`, ou null s'il n'a pas été retrouvé. */
export function faceOf(look: string, frame = "1"): string | null {
  const [other, expression] = frame.split(":");
  const known = faces[expression ? other : look];
  return known?.[expression ?? frame] ?? known?.["1"] ?? known?.normal ?? null;
}

export const dialogs = readData<RawDialog[]>("dialogs").map((d) => ({
  ...d,
  condition: d.condition ? parseCondition(d.condition) : null,
  // Le responsable du POUM joue aussi le Poum Noël.
  person: d.id === "xmas" ? "Le Poum Noël" : personByLook.get(d.look) ?? null,
  links: Object.fromEntries(Object.entries(d.links).map(([id, link]) => [id, { ...link, condition: link.condition ? parseCondition(link.condition) : null }])),
}));
export type Dialog = (typeof dialogs)[number];
export const dialogById = new Map(dialogs.map((d) => [d.id, d]));

/** Dialogues d'un lieu où ce personnage propose ses quêtes. */
export const givingDialogs = (from: string) => dialogs.filter((d) => d.kind === "open" && Object.values(d.phases).some((p) => p.quests === from));
/** Nom de celui qui donne une quête. */
export const giverName = (from: string) => people.find((p) => p.id === from)?.name ?? givingDialogs(from)[0]?.person ?? null;
/** Lieu où l'on valide une quête : celui de son dialogue, ou celui du personnage. */
export const giverPlace = (from: string) => givingDialogs(from).find((d) => d.place)?.place ?? people.find((p) => p.id === from)!.place;

export const goalPlace = (g: QuestGoal): string | null => g.place ?? (g.type === "talk" ? dialogById.get(g.dialog)!.place : null);

for (const q of questById.values()) giverPlace(q.from);

import type { School } from "@naturalchimie/common/schoolNames.ts";
import { parseCondition } from "./conditions.ts";
import { readData } from "./items.ts";
import { questById, type QuestGoal } from "./questSteps.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";

/** A line from a character, and what happens when it is heard. */
type Phase = {
  text: string;
  /** Narration text: nobody speaks. */
  narration?: boolean;
  /** Expression of the character, or « personnage:expression » when another one takes the floor. */
  frame?: string;
  /** Player's answers, or lines that follow directly. With nothing after, the dialogue is over. */
  next?: string[];
  /** The dialogue ends badly: the quest does not advance. */
  failed?: boolean;
  /** Character whose quests are offered. */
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
  /** Name of the character's drawing in the archive. */
  look: string;
  kind: "open" | "quest" | "cauldron";
  condition: string | null;
  /** Opens on its own when the player arrives. */
  auto: boolean;
  phases: Record<string, Phase>;
  links: Record<string, Link<string>>;
};

const people = readData<{ id: string; name: string; look: string; place: string }[]>("people");
/** The archive only names those who give quests. The others carried the working name of the dialogue as a title. */
const OTHERS: [look: string, name: string][] = [
  ["apsellfbg", "La pépite dorée"], ["apsnow", "Bonhomme de neige"], ["cadkeeper2", "Gardien des chaudrons"], ["cadkeeper3", "Gardien des chaudrons"], ["gmjard", "Le jardinier fantôme"],
  ["guchx", "Chouettex"], ["gucup", "Commissaire de la Coupe"], ["gutroc", "Le Troc Trotteur"], ["guchxemp", "Guichet Chouettex"], ["gudkeeper", "Gardien du donjon"], ["gujoura", "Journaliste"], ["gurabbit", "Lapin"], ["gurat", "Rat"], ["guhair", "Oscar Surtouffe"],
  ["gusellagora", "La potion joyeuse"], ["jzarcheo", "Archéologue"], ["jzlesee", "Lésée Torniche"], ["jzmonster", "Monstre gardien"], ["jzmysta", "Contact louche"],
  ["jzpoumb", "Souvenirs du POUM"], ["jzrhesus", "Rhésus"], ["jzylas", "Ylasse"], ["skdaft", "Arun & Daworld"], ["kat", "Katarina"], ["sksellmedi", "Super Supérette"],
];
const personByLook = new Map([...OTHERS, ...people.map((p): [string, string] => [p.look, p.name])]);

/** Available drawings: for each character, the image of each expression. */
const faces = readData<Record<string, Record<string, string>>>("faces");
/** Image of a character in `client/public/people`, or null if it was not recovered. */
export function faceOf(look: string, frame = "1"): string | null {
  const [other, expression] = frame.split(":");
  const known = faces[expression ? other : look];
  return known?.[expression ?? frame] ?? known?.["1"] ?? known?.normal ?? null;
}

export const dialogs = readData<RawDialog[]>("dialogs").map((d) => ({
  ...d,
  condition: d.condition ? parseCondition(d.condition) : null,
  // The head of the POUM also plays the Poum Noël.
  person: d.id === "xmas" ? "Le Poum Noël" : personByLook.get(d.look) ?? null,
  links: Object.fromEntries(Object.entries(d.links).map(([id, link]) => [id, { ...link, condition: link.condition ? parseCondition(link.condition) : null }])),
}));
export type Dialog = (typeof dialogs)[number];
export const dialogById = new Map(dialogs.map((d) => [d.id, d]));

/** Dialogues of a place where this character offers their quests. */
export const givingDialogs = (from: string) => dialogs.filter((d) => d.kind === "open" && Object.values(d.phases).some((p) => p.quests === from));
/** Name of the one who gives a quest. */
export const giverName = (from: string) => people.find((p) => p.id === from)?.name ?? givingDialogs(from)[0]?.person ?? null;
/** Place where a quest is validated: that of its dialogue, or that of the character. */
export const giverPlace = (from: string) => givingDialogs(from).find((d) => d.place)?.place ?? people.find((p) => p.id === from)!.place;

export const goalPlace = (g: QuestGoal): string | null => g.place ?? (g.type === "talk" ? dialogById.get(g.dialog)!.place : null);

for (const q of questById.values()) giverPlace(q.from);

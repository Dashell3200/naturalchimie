import { useCallback, useEffect, useRef, useState } from "react";
import type { GameConfig } from "../engine/game.ts";
import type { Goal } from "../engine/goals.ts";
import type { Right } from "../classRights.ts";
import type { School } from "../schoolNames.ts";
import type { LogDetails, LogKind } from "../server/classes.ts";
import type { Way } from "../server/kingdom.ts";
import type { DialogView } from "../server/dialogs.ts";
import type { Notice, PlayReport, QuestView } from "../server/quests.ts";

export type RaceTime = { season: number; running: boolean; until: string };
export type ClassList = {
  race: RaceTime;
  classes: { id: number; name: string; school: School; grade: number; members: number; open: boolean }[];
  /** Sans nom quand la classe a été dissoute. */
  application: { id: number | null; name: string | null; refused: boolean } | null;
  creationBlocked: string | null;
};
export type PublicClass = {
  id: number;
  name: string;
  school: School;
  schoolName: string;
  grade: number;
  victories: number;
  presentation: string;
  since: string;
  members: { username: string; avatar: string; grade: number }[];
  applicationBlocked: string | null;
};
export type ClassLogLine = { id: number; kind: LogKind; author: string | null; target: string | null; gold: number | null; details: LogDetails | null; at: string };

type RaceAction = { id: string; name: string; description: string; blocked: string | null };
export type RaceInfo = {
  race: RaceTime;
  rights: Right[];
  gold: number;
  blocked: string | null;
  prizes: { item: string; name: string; quantity: number; isRecipe: boolean }[];
  receivers: string[];
  doublers: { play: number; brew: number };
  state: {
    level: number;
    rank: number | null;
    wheels: number;
    /** null pendant la trêve. */
    objective: {
      needs: { item: string; quantity: number; given: number; actions: RaceAction[] }[];
      atWell: boolean;
      /** Ce que le joueur possède et peut donner. */
      offers: Quantities;
      /** Prix d'un élément en kubors, ou null. */
      payment: number | null;
    } | null;
    jokers: { owned: number; price: number; buyBlocked: string | null; useBlocked: string | null };
    actions: RaceAction[];
    reputations: { guild: boolean; school: boolean };
    points: number;
    earned: number;
    tree: { id: string; name: string; place: [number, number]; max: number; level: number; after: string[]; current: string | null; next: string | null; blocked: string | null }[];
    spied: { id: string; name: string; description: string } | null;
    schoolRank: number | null;
    maxSteps: number;
    rewards: { id: string; name: string; summary: string; line: number; step: number }[];
  } | null;
};
export type RaceScores = {
  race: RaceTime;
  schools: { school: School; name: string; points: number; rank: number }[];
  classes: { id: number; name: string; school: School; level: number; rank: number }[];
};
export type OwnClass = {
  id: number;
  name: string;
  school: School;
  grade: number;
  presentation: string;
  gold: number;
  guildReputation: number;
  schoolReputation: number;
  race: RaceTime;
  rights: Right[];
  recruiting: boolean;
  recruitingBlocked: string | null;
  members: { username: string; avatar: string; grade: number; rights: Right[]; since: string }[];
  /** null sans le droit de recruter. */
  applicants: { username: string; avatar: string; grade: number; since: string }[] | null;
  log: ClassLogLine[];
};

export type { DialogView, Notice, QuestView, Way };
export type QuestList = { quests: QuestView[]; max: number };
export type Talk = { view: DialogView | null; quest: QuestView | null };

export type Play = {
  id: number;
  place: string;
  placeId: string;
  config: GameConfig;
  seed: string;
  actions: string;
  status: "active" | "finished" | "abandoned";
  score: number | null;
  level: number | null;
  gains: { xp: number; gold: number; golden?: { gold: number; items: Quantities }; items: Quantities; standing?: ReputationGain[] } | null;
  /** Partie comptée pour la Coupe des écoles. */
  isCup: boolean;
  /** Score à battre donné par l'aurificateur, ou null. */
  goldScore: number | null;
  /** Ce que la partie a apporté à la quête suivie. */
  questReport: PlayReport | null;
};
export type Quantities = Record<string, number>;
export type Me = {
  username: string;
  /** À donner au composant Avatar. */
  avatar: string;
  faceChosen: boolean;
  /** Un halo vert baigne chaque lieu. */
  haunted: boolean;
  tokens: number;
  dailyTokens: number;
  gold: number;
  xp: number;
  xpNeeded: number | null;
  grade: number;
  gradeName: string;
  /** Niveau à valider en choisissant une recette, ou null. */
  gradeUp: { name: string; elements: number; more: number; recipes: { id: string; name: string; category: string; categoryName: string; description: string }[]; schoolRecipe: string | null } | null;
  /** null sans école */
  school: string | null;
  schoolClass: { id: number; name: string } | null;
  place: string;
  /** Pourquoi on ne peut pas jouer ici, ou null. */
  playBlocked: string | null;
  /** La prochaine partie compte pour la Coupe des écoles. */
  isCup: boolean;
  /** Étape de la quête suivie qui se joue ici, ou null. */
  questGoal: { title: string; goal: Goal } | null;
  quest: { name: string; ready: boolean; steps: string[] } | null;
  /** Messages non lus. */
  unread: number;
  moderator: boolean;
  /** null si ce serveur n'a pas de mode admin. */
  admin: boolean | null;
  energy: number;
  maxEnergy: number;
  activePlay: Play | null;
};
export type Bag = {
  items: Quantities;
  belt: (string | null)[];
  /** Objets mis de côté pour la quête suivie, et ceux que sa recette peut consommer. */
  quest: Quantities;
  questIngredients: Quantities;
};
export type Rank = { id: string; category: string; level: number; rank: string; points: number; next: number | null };
export type KnownRecipe = {
  id: string;
  name: string;
  /** École dont vient la recette. */
  school: string;
  category: string;
  description: string;
  flavor: string;
  needs: { item: string; quantity: number }[];
  /** Objet créé, ou null pour un effet sur le joueur. */
  result: { item: string; quantity: number } | null;
  uses: number;
  forbidden: boolean;
  /** Prêtée le temps d'une étape de quête. */
  lent: boolean;
  rankChance: number;
};
export type Grimoire = { total: number; cauldronHere: boolean; keeper: string | null; ranks: Rank[]; recipes: KnownRecipe[] };
export type KeeperRemark = { text: string; face: string | null };
export type CauldronOutcome =
  | { success: false; remark: KeeperRemark | null }
  | { success: true; remark: KeeperRemark | null; recipe: string; confiscated: boolean; result: { type: string; text: string; items: Quantities; detail: string | null }; rankPoint: string | null; rankUp: { category: string; rank: string } | null; forQuest: boolean; view?: DialogView | null };
export type ReputationGain = { school: string; name: string; gained: number; rank: number; rankName: string; percent: number };
export type Reputation = { id: string; name: string; points: number; rank: number; rankName: string; next: number | null; percent: number };
export type MapPlace = { id: string; name: string; school: School; position: [number, number]; belt: boolean; rareElements: (string | null)[] };
export type Kingdom = {
  energy: number;
  maxEnergy: number;
  place: {
    id: string;
    name: string;
    description: string;
    /** À qui appartient le lieu, par exemple « terrain d'Audepint ». */
    ground: string;
    region: string;
    /** null pour un élément que le joueur n'a pas encore découvert ici. */
    rareElements: (string | null)[];
    belt: boolean;
    cauldron: boolean;
    /** Forum qui se trouve ici, ou null. */
    forum: string | null;
    canRest: boolean;
    playBlocked: string | null;
  };
  ways: Way[];
  cupPlace: string;
  potions: number;
  canCallChouettex: boolean;
  map: MapPlace[];
  shops: { id: string; name: string; closed: string | null }[];
  enrolments: { id: string; name: string; blocked: string | null }[];
  leaving: { school: string; cost: number } | null;
  people: { id: string; name: string; forQuest: boolean; auto: boolean }[];
  quest: QuestView | null;
  reputations: Reputation[];
  teleporters: { id: string; name: string; description: string; readyAt: string | null }[];
};
export type Product = {
  id: string;
  /** Objet d'inventaire, ou null pour une recette, une collection ou une poche. */
  item: string | null;
  /** Dessin de l'article quand ce n'est pas un objet. */
  image: string | null;
  name: string;
  description: string;
  tokens: number;
  gold: number;
  /** Ce qu'il faut donner en échange, chez le Troc Trotteur. */
  wants: { item: string; quantity: number; stock: number }[] | null;
  quantity: number;
  max: number;
  owned: boolean;
  locked: string | null;
  /** Achats encore possibles aujourd'hui, ou null sans limite. */
  left: number | null;
};
export type Shop = {
  id: string;
  name: string;
  intro: string;
  place: string;
  face: string | null;
  tokens: number;
  gold: number;
  products: Product[];
  buys: { item: string; lot: number; gold: number; stock: number }[];
};
export type News = {
  /** Comme « 2026-12-22 ». */
  day: string;
  /** Faux pour un ancien numéro. */
  today: boolean;
  archives: string[];
  news: { day: string; title: string; text: string }[];
  pastCups: { day: string; place: string; winners: { trophy: string; school: string | null }[] }[];
  article: { id: number; rubric: string; title: string; body: string; author: string; publishedOn: string } | null;
  ads: { id: number; body: string; author: string; className: string | null }[];
  cup: {
    /** Points de chaque école à la fin de chaque jour de la semaine, dans l'ordre des trophées. */
    days: { school: School; points: number[] }[][];
    place: { id: string; name: string; position: [number, number] };
    until: string;
    /** Pourquoi on ne participe pas, ou null. */
    blocked: string | null;
    mine: number | null;
    trophies: { id: string; name: string; rule: string; perk: string; holder: string | null; schools: { school: School; name: string; points: number }[] }[];
    top: { username: string; school: School; score: number }[];
  };
  troc: { id: string; name: string };
  boards: { name: string; place: string | null; scores: { username: string; school: School; score: number }[] }[];
  zoom: { title: string; item: string; text: string };
  recipe: { name: string; category: string; description: string; flavor: string };
  /** Photo de Noël tirée au sort ce jour-là. */
  photo: { username: string; avatar: string; tokens: number; snowballs: number } | null;
  /** Lieu où sont cachées les boules de Noël, pendant la fête. */
  balls: string | null;
};
export type Rankings = {
  places: { id: string; name: string; school: School }[];
  page: number;
  pages: number;
  missing: string | null;
  scores: { position: number; username: string; school: School; score: number; place: string; at: string; highlight: boolean }[];
};
export type Contact = { username: string; avatar: string; school: School; gradeName: string };
export type Photo = { id: number; avatar: string; year: number; at: string; won: boolean };
export type Perks = { pin: boolean; stamps: number; colors: string[]; smileys: { name: string; quantity: number }[] };
export type ForumList = { id: string; name: string; description: string; blocked: string | null; topics: number; unread: number; lastAt: string | null }[];
export type ForumTopics = {
  id: string;
  name: string;
  description: string;
  writeBlocked: string | null;
  perks: Perks;
  page: number;
  pages: number;
  topics: { id: number; title: string; pinned: boolean; locked: boolean; unread: boolean; author: string | null; answers: number; lastAuthor: string | null; lastAt: string }[];
};
export type TopicView = {
  id: number;
  title: string;
  pinned: boolean;
  locked: boolean;
  forum: { id: string; name: string };
  page: number;
  pages: number;
  moderator: boolean;
  writeBlocked: string | null;
  perks: Perks;
  /** Un message effacé n'a plus de texte. L'auteur est null si son compte a été supprimé. */
  posts: {
    id: number; body: string | null; removedBy: "author" | "moderator" | null; color: string | null; at: string; mine: boolean;
    author: { username: string; avatar: string; title: string; school: School | null; moderator: boolean } | null;
  }[];
};
export type Mail = { id: number; sent: boolean; fromGame: boolean; other: string | null; subject: string; at: string; read: boolean; archived: boolean };
export type Mailbox = { messages: Mail[]; page: number; pages: number; blocked: string[] };
export type PressItem = {
  id: number;
  kind: "article" | "ad";
  rubric: number | null;
  title: string;
  body: string;
  days: number | null;
  status: "draft" | "submitted" | "accepted" | "refused" | "published";
  refusal: string | null;
  publishedOn: string | null;
  forClass: boolean;
};
export type ModerationQueue = {
  reports: { id: number; reason: string; at: string; reporter: string; author: string | null; body: string; postId: number | null; topicId: number | null; topic: string | null; subject: string | null; removed: boolean }[];
  press: { id: number; kind: "article" | "ad"; rubric: number | null; title: string; body: string; days: number | null; author: string; className: string | null; at: string }[];
  muted: { username: string; until: string }[];
};
export type Profile = {
  username: string;
  avatar: string;
  grade: number;
  gradeName: string;
  /** Éléments gagnés à chaque partie. */
  elementsWon: number;
  /** Titre choisi par le joueur. */
  title: { id: string; name: string } | null;
  goals: { name: string; value: number; won: { id: string; name: string }[]; next: number | null }[];
  /** Petit mot du joueur, avec ses smileys. */
  dedication: string | null;
  collection: { id: string; name: string; description: string; image: string }[];
  ranks: Rank[];
  schoolId: string;
  school: string | null;
  schoolClass: { id: number; name: string } | null;
  reputations: Reputation[];
};

export type Prize = "pyram1" | "pyram3" | "pyram5" | "slot" | "pa" | "recipe" | "elt_earth" | "elt_water" | "elt_fire" | "elt_wind";
export type Spin = { prize: Prize; text: string; items: Quantities; hat: boolean; owls: number };
export type Sponsored = { steps: number[]; friends: { username: string; avatar: string; gradeName: string; games: number }[] };

export class ApiError extends Error {
  /** 0 quand le serveur n'a pas pu être joint. */
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type NoticeListener = (notices: Notice[]) => void;
const noticeListeners = new Set<NoticeListener>();
/** Le serveur n'annonce chaque événement qu'une fois, dans la réponse de n'importe quelle action. */
export function listenNotices(listener: NoticeListener): () => void {
  noticeListeners.add(listener);
  return () => void noticeListeners.delete(listener);
}

export async function api<T>(method: "GET" | "POST" | "DELETE", url: string, body?: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      keepalive: true, // un coup joué juste avant de fermer la page part quand même
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Le serveur ne répond pas. Vérifiez votre connexion.");
  }
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, data?.error ?? "Une erreur est survenue. Réessayez.");
  if (data?.notices?.length) noticeListeners.forEach((listener) => listener(data.notices));
  return data as T;
}

export const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : "Une erreur est survenue. Réessayez.";

/** Lit une adresse de l'API et garde la dernière réponse. */
export type AdminView = {
  on: boolean; grade: number; maxGrade: number; place: string; places: { id: string; name: string }[];
  reputations: Record<School, number>; maxReputation: number;
};

export function useApi<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const request = ++latest.current; // une réponse en retard ne remplace pas la plus récente
    try {
      const answer = await api<T>("GET", url);
      if (request !== latest.current) return;
      setData(answer);
      setError("");
    } catch (e) {
      if (request === latest.current) setError(messageOf(e));
    }
  }, [url]);
  useEffect(() => {
    setData(null);
    void reload();
  }, [reload]);
  return { data, setData, error, setError, reload };
}

/** What the API answers. The server builds these shapes and the browser reads them: both import them from here. */
import type { Right } from "./classRules.ts";
import type { GameConfig } from "./engine/game.ts";
import type { Goal } from "./engine/goals.ts";
import type { Quantities } from "./quantities.ts";
import type { School } from "./schoolNames.ts";

export type ReputationGain = { school: School; name: string; gained: number; rank: number; rankName: string; percent: number };
/** Ce qui vient de se passer, à montrer au joueur. Le texte peut mettre des mots **en gras**. */
export type Notice = {
  title?: string; text: string; rewards?: string[]; items?: Quantities;
  /** Fin d'une quête : ses gains chiffrés sont montrés à part. */
  quest?: { name: string; xp: number; gold: number; reputations: ReputationGain[] };
};

/** Ce qui vient d'être créé. */
export type Created = { id: number };
/** Le navigateur montre les nouvelles jointes à n'importe quelle réponse. */
export type WithNotices<T> = T & { notices: Notice[] };

/** Une transmutation, avant que le gardien ne la commente. */
export type Brew =
  | { success: false }
  | {
      success: true;
      recipe: string;
      recipeId: string;
      category: string;
      /** Vrai si le joueur connaissait déjà la recette. */
      wasKnown: boolean;
      /** Vrai si le gardien a confisqué le résultat d'une recette interdite. */
      confiscated: boolean;
      /** `detail` nomme le smiley, la couleur ou l'effet produit. */
      result: { type: "add" | "win" | "face" | "spirit" | "smiley" | "color" | "keeper" | "kaboom"; text: string; items: Quantities; detail: string | null };
      /** Catégorie qui vient de gagner un point de rang. */
      rankPoint: string | null;
      rankUp: { category: string; rank: string } | null;
      /** Vrai si la quête suivie demandait cette transmutation. */
      forQuest: boolean;
      /** Élément rendu par un savoir de la classe. */
      saved: string | null;
    };
export type KeeperRemark = { text: string; face: string | null };

// --- Classes ---

export type LogKind =
  | "created" | "joined" | "left" | "fired" | "rights" | "gold" | "reputation"
  | "given" | "completed" | "learned" | "joker" | "jokerUsed" | "action" | "ranked" | "rewards" | "awarded" | "ad";
/** Précisions propres à chaque sorte de ligne : objets donnés, savoir appris, rang… */
export type LogDetails = {
  given?: Quantities; powers?: string[]; level?: number; prize?: "wheel" | "knowledge"; knowledge?: string; points?: number;
  school?: School; rank?: number; wheels?: number; rewards?: string[]; item?: string;
};
export type RaceTime = {
  /** Numéro de la lutte en cours, ou de celle qui vient de finir. */
  season: number;
  running: boolean;
  /** Jour de la prochaine bascule, à 0 h 30. */
  until: string;
};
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
/** Ce que la classe a accepté d'un don au puits. */
export type Donation = { given: Quantities; used: Quantities; completed: boolean };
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

// --- Quêtes, dialogues et parties ---

export type QuestStep = {
  index: number;
  done: boolean;
  title: string;
  /** Lieu de l'étape, ou null quand elle le garde secret. */
  place: { id: string; name: string } | null;
  needs: { item: string; want: number; have: number }[];
  /** Tous ces éléments doivent être réunis dans la même partie. */
  together: boolean;
  gold: number;
  score: number | null;
  recipe: { name: string; times: number; made: number } | null;
  /** Geste à faire sur place, quand le joueur y est. */
  action: { label: string; possible: boolean } | null;
};
export type QuestView = {
  id: string;
  name: string;
  /** null quand personne ne la donne. */
  giver: string | null;
  text: string;
  /** Vrai pour la quête suivie. */
  current: boolean;
  canAbandon: boolean;
  goals: QuestStep[];
  /** Vrai s'il reste des étapes à découvrir. */
  more: boolean;
  bag: Quantities;
  end: { place: { id: string; name: string } | null; here: boolean } | null;
};
export type PlayReport = { quest: string; items: Quantities; done: boolean };
type Choice = { id: string; text: string };
export type DialogPage = "play" | "quest" | "profile" | "album" | "wheel" | "sponsored" | "messages";
export type DialogView = {
  dialog: string;
  person: string;
  text: string;
  narration: boolean;
  /** Lieu à montrer, quand la scène se passe ailleurs que là où est le joueur. */
  scene: string | null;
  /** Dessin de celui qui parle. */
  face: string | null;
  choices: Choice[];
  /** Page à ouvrir ensuite. */
  go: DialogPage | null;
  /** Vrai quand un halo vert baigne les lieux. */
  haunted: boolean;
  items: Quantities;
  offers: { id: string; name: string; text: string; daily: boolean }[] | null;
  locked: { id: string; name: string; reason: string }[];
};
export type QuestList = { quests: QuestView[]; max: number };
export type Reply = { view: DialogView | null; quest: QuestView | null };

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
/** What using or throwing an item gave. */
export type ItemUse = { text: string; items: Quantities };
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
export type CauldronOutcome = Brew & { remark: KeeperRemark | null; view?: DialogView | null };
export type Reputation = { id: string; name: string; points: number; rank: number; rankName: string; next: number | null; percent: number };
export type Way = {
  id: string; name: string;
  /** Points de déplacement depuis le lieu actuel, étapes comprises. */
  cost: number;
  blocked: string | null;
  /** Dialogue de celui qui reçoit les visiteurs d'un lieu fermé. On y va sans fatigue, le temps de la conversation. */
  visit: string | null;
  /** Étape précédente du trajet : le lieu actuel pour un voisin. */
  from: string;
  /** Chemin dessiné depuis l'étape précédente. */
  road: [number, number][] | null;
};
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
export type Purchase = { received: string; shop: Shop };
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
export type Wheel = { owls: number };
export type Spin = Wheel & { prize: Prize; text: string; items: Quantities; hat: boolean };
export type Sponsored = { steps: number[]; friends: { username: string; avatar: string; gradeName: string; games: number }[] };

export type AdminView = {
  on: boolean; grade: number; maxGrade: number; place: string; places: { id: string; name: string }[];
  reputations: Record<School, number>; maxReputation: number;
};

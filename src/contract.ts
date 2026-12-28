/** What the API answers. The server builds these shapes and the browser reads them: both import them from here. */
import type { Right } from "./classRules.ts";
import type { GameConfig } from "./engine/game.ts";
import type { Goal } from "./engine/goals.ts";
import type { Quantities } from "./quantities.ts";
import type { School } from "./schoolNames.ts";

export type ReputationGain = { school: School; name: string; gained: number; rank: number; rankName: string; percent: number };
/** What just happened, to show the player. The text may put words **in bold**. */
export type Notice = {
  title?: string; text: string; rewards?: string[]; items?: Quantities;
  /** End of a quest: its numeric rewards are shown separately. */
  quest?: { name: string; xp: number; gold: number; reputations: ReputationGain[] };
};

/** What has just been created. */
export type Created = { id: number };
/** The browser shows the news attached to any response. */
export type WithNotices<T> = T & { notices: Notice[] };

/** A transmutation, before the keeper comments on it. */
export type Brew =
  | { success: false }
  | {
      success: true;
      recipe: string;
      recipeId: string;
      category: string;
      /** True if the player already knew the recipe. */
      wasKnown: boolean;
      /** True if the keeper confiscated the result of a forbidden recipe. */
      confiscated: boolean;
      /** `detail` names the smiley, color or effect produced. */
      result: { type: "add" | "win" | "face" | "spirit" | "smiley" | "color" | "keeper" | "kaboom"; text: string; items: Quantities; detail: string | null };
      /** Category that has just gained a rank point. */
      rankPoint: string | null;
      rankUp: { category: string; rank: string } | null;
      /** True if the followed quest asked for this transmutation. */
      forQuest: boolean;
      /** Element given back by a class knowledge. */
      saved: string | null;
    };
export type KeeperRemark = { text: string; face: string | null };

// --- Classes ---

export type LogKind =
  | "created" | "joined" | "left" | "fired" | "rights" | "gold" | "reputation"
  | "given" | "completed" | "learned" | "joker" | "jokerUsed" | "action" | "ranked" | "rewards" | "awarded" | "ad";
/** Details specific to each kind of line: items given, knowledge learned, rank… */
export type LogDetails = {
  given?: Quantities; powers?: string[]; level?: number; prize?: "wheel" | "knowledge"; knowledge?: string; points?: number;
  school?: School; rank?: number; wheels?: number; rewards?: string[]; item?: string;
};
export type RaceTime = {
  /** Number of the current race, or of the one that just ended. */
  season: number;
  running: boolean;
  /** Day of the next switch, at 0:30. */
  until: string;
};
export type ClassList = {
  race: RaceTime;
  classes: { id: number; name: string; school: School; grade: number; members: number; open: boolean }[];
  /** No name when the class has been dissolved. */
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
    /** null during the truce. */
    objective: {
      needs: { item: string; quantity: number; given: number; actions: RaceAction[] }[];
      atWell: boolean;
      /** What the player owns and can give. */
      offers: Quantities;
      /** Price of an element in kubors, or null. */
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
/** What the class accepted from a donation to the well. */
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
  /** null without the right to recruit. */
  applicants: { username: string; avatar: string; grade: number; since: string }[] | null;
  log: ClassLogLine[];
};

// --- Quests, dialogues and plays ---

export type QuestStep = {
  index: number;
  done: boolean;
  title: string;
  /** Place of the step, or null when it keeps it secret. */
  place: { id: string; name: string } | null;
  needs: { item: string; want: number; have: number }[];
  /** All these elements must be gathered in the same play. */
  together: boolean;
  gold: number;
  score: number | null;
  recipe: { name: string; times: number; made: number } | null;
  /** Action to perform on site, when the player is there. */
  action: { label: string; possible: boolean } | null;
};
export type QuestView = {
  id: string;
  name: string;
  /** null when nobody gives it. */
  giver: string | null;
  text: string;
  /** True for the followed quest. */
  current: boolean;
  canAbandon: boolean;
  goals: QuestStep[];
  /** True if there are steps left to discover. */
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
  /** Place to show, when the scene happens somewhere other than where the player is. */
  scene: string | null;
  /** Drawing of the one speaking. */
  face: string | null;
  choices: Choice[];
  /** Page to open next. */
  go: DialogPage | null;
  /** True when a green halo bathes the places. */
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
  /** Play counted for the Schools' Cup. */
  isCup: boolean;
  /** Score to beat given by the aurificateur, or null. */
  goldScore: number | null;
  /** What the play brought to the followed quest. */
  questReport: PlayReport | null;
};
export type Me = {
  username: string;
  /** To pass to the Avatar component. */
  avatar: string;
  faceChosen: boolean;
  /** A green halo bathes each place. */
  haunted: boolean;
  tokens: number;
  dailyTokens: number;
  gold: number;
  xp: number;
  xpNeeded: number | null;
  grade: number;
  gradeName: string;
  /** Level to validate by choosing a recipe, or null. */
  gradeUp: { name: string; elements: number; more: number; recipes: { id: string; name: string; category: string; categoryName: string; description: string }[]; schoolRecipe: string | null } | null;
  /** null without a school */
  school: string | null;
  schoolClass: { id: number; name: string } | null;
  place: string;
  /** Why one cannot play here, or null. */
  playBlocked: string | null;
  /** The next play counts for the Schools' Cup. */
  isCup: boolean;
  /** Step of the followed quest that is played here, or null. */
  questGoal: { title: string; goal: Goal } | null;
  quest: { name: string; ready: boolean; steps: string[] } | null;
  /** Messages non lus. */
  unread: number;
  moderator: boolean;
  /** null if this server has no admin mode. */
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
  /** Items set aside for the followed quest, and those its recipe can consume. */
  quest: Quantities;
  questIngredients: Quantities;
};
export type Rank = { id: string; category: string; level: number; rank: string; points: number; next: number | null };
export type KnownRecipe = {
  id: string;
  name: string;
  /** School the recipe comes from. */
  school: string;
  category: string;
  description: string;
  flavor: string;
  needs: { item: string; quantity: number }[];
  /** Item created, or null for an effect on the player. */
  result: { item: string; quantity: number } | null;
  uses: number;
  forbidden: boolean;
  /** Lent for the duration of a quest step. */
  lent: boolean;
  rankChance: number;
};
export type Grimoire = { total: number; cauldronHere: boolean; keeper: string | null; ranks: Rank[]; recipes: KnownRecipe[] };
export type CauldronOutcome = Brew & { remark: KeeperRemark | null; view?: DialogView | null };
export type Reputation = { id: string; name: string; points: number; rank: number; rankName: string; next: number | null; percent: number };
export type Way = {
  id: string; name: string;
  /** Movement points from the current place, steps included. */
  cost: number;
  blocked: string | null;
  /** Dialogue of the one who receives visitors at a closed place. Going there costs no fatigue, for the time of the conversation. */
  visit: string | null;
  /** Previous step of the route: the current place for a neighbor. */
  from: string;
  /** Path drawn from the previous step. */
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
    /** Who the place belongs to, for example « terrain d'Audepint ». */
    ground: string;
    region: string;
    /** null for an element the player has not yet discovered here. */
    rareElements: (string | null)[];
    belt: boolean;
    cauldron: boolean;
    /** Forum located here, or null. */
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
  /** Inventory item, or null for a recipe, a collection or a pocket. */
  item: string | null;
  /** Drawing of the article when it is not an item. */
  image: string | null;
  name: string;
  description: string;
  tokens: number;
  gold: number;
  /** What must be given in exchange, at the Troc Trotteur. */
  wants: { item: string; quantity: number; stock: number }[] | null;
  quantity: number;
  max: number;
  owned: boolean;
  locked: string | null;
  /** Purchases still possible today, or null if unlimited. */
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
  /** Like « 2026-12-22 ». */
  day: string;
  /** False for a back issue. */
  today: boolean;
  archives: string[];
  news: { day: string; title: string; text: string }[];
  pastCups: { day: string; place: string; winners: { trophy: string; school: string | null }[] }[];
  article: { id: number; rubric: string; title: string; body: string; author: string; publishedOn: string } | null;
  ads: { id: number; body: string; author: string; className: string | null }[];
  cup: {
    /** Points of each school at the end of each day of the week, in the order of the trophies. */
    days: { school: School; points: number[] }[][];
    place: { id: string; name: string; position: [number, number] };
    until: string;
    /** Why one does not take part, or null. */
    blocked: string | null;
    mine: number | null;
    trophies: { id: string; name: string; rule: string; perk: string; holder: string | null; schools: { school: School; name: string; points: number }[] }[];
    top: { username: string; school: School; score: number }[];
  };
  troc: { id: string; name: string };
  boards: { name: string; place: string | null; scores: { username: string; school: School; score: number }[] }[];
  zoom: { title: string; item: string; text: string };
  recipe: { name: string; category: string; description: string; flavor: string };
  /** Christmas photo drawn at random that day. */
  photo: { username: string; avatar: string; tokens: number; snowballs: number } | null;
  /** Place where the Christmas baubles are hidden, during the festival. */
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
  /** A deleted message has no text left. The author is null if their account was deleted. */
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
  /** Elements gained on each play. */
  elementsWon: number;
  /** Title chosen by the player. */
  title: { id: string; name: string } | null;
  goals: { name: string; value: number; won: { id: string; name: string }[]; next: number | null }[];
  /** Short note from the player, with their smileys. */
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

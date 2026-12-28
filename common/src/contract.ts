/** What the API answers. The server builds these shapes and the browser reads them: both import them from here. */
import type { Text } from "./text.ts";
import type { Right } from "./classRules.ts";
import type { GameConfig } from "./engine/game.ts";
import type { Quantities } from "./quantities.ts";
import type { School } from "./schools.ts";

export type ReputationGain = { school: School; name: Text; gained: number; rank: number; rankName: Text; percent: number };
/** What just happened, to show the player. The text may put words **in bold**. */
export type Notice = {
  title?: Text; text: Text; rewards?: Text[]; items?: Quantities;
  /** End of a quest: its numeric rewards are shown separately. */
  quest?: { name: Text; xp: number; gold: number; reputations: ReputationGain[] };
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
      recipe: Text;
      recipeId: string;
      category: string;
      /** True if the player already knew the recipe. */
      wasKnown: boolean;
      /** True if the keeper confiscated the result of a forbidden recipe. */
      confiscated: boolean;
      /** `detail` names the smiley, color or effect produced. */
      result: { type: "add" | "win" | "face" | "spirit" | "smiley" | "color" | "keeper" | "kaboom"; text: Text; items: Quantities; detail: string | null };
      /** Category that has just gained a rank point. */
      rankPoint: string | null;
      rankUp: { category: Text; rank: Text } | null;
      /** True if the followed quest asked for this transmutation. */
      forQuest: boolean;
      /** Element given back by a class knowledge. */
      saved: string | null;
    };
export type KeeperRemark = { text: Text; face: string | null };

// --- Classes ---

export type LogKind =
  | "created" | "joined" | "left" | "fired" | "rights" | "gold" | "reputation"
  | "given" | "completed" | "learned" | "joker" | "jokerUsed" | "action" | "ranked" | "rewards" | "awarded" | "ad";
/** Details specific to each kind of line: items given, knowledge learned, rank… */
export type LogDetails = {
  given?: Quantities; powers?: string[]; level?: number; prize?: "wheel" | "knowledge"; knowledge?: string; points?: number;
  school?: School; rank?: number; wheels?: number; item?: string;
  /** Those of old lines are already written. */
  rewards?: (Text | string)[]; award?: Text | string;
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
  creationBlocked: Text | null;
};
export type PublicClass = {
  id: number;
  name: string;
  school: School;
  schoolName: Text;
  grade: number;
  victories: number;
  presentation: string;
  since: string;
  members: { username: string; avatar: string; grade: number }[];
  applicationBlocked: Text | null;
};
export type ClassLogLine = { id: number; kind: LogKind; author: string | null; target: string | null; gold: number | null; details: LogDetails | null; at: string };

type RaceAction = { id: string; name: Text; description: Text; blocked: Text | null };
export type RaceInfo = {
  race: RaceTime;
  rights: Right[];
  gold: number;
  blocked: Text | null;
  prizes: { item: string; name: Text; quantity: number; isRecipe: boolean }[];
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
    jokers: { owned: number; price: number; buyBlocked: Text | null; useBlocked: Text | null };
    actions: RaceAction[];
    reputations: { guild: boolean; school: boolean };
    points: number;
    earned: number;
    tree: { id: string; name: Text; place: [number, number]; max: number; level: number; after: string[]; current: Text | null; next: Text | null; blocked: Text | null }[];
    spied: { id: string; name: Text; description: Text } | null;
    schoolRank: number | null;
    maxSteps: number;
    rewards: { id: string; name: Text; summary: Text; line: number; step: number }[];
  } | null;
};
/** What the class wins with an objective. */
export type ObjectivePrize = "knowledge" | "wheel";
/** What the class accepted from a donation to the well. `prize`: the donation completed the objective. */
export type Donation = { given: Quantities; used: Quantities; prize: ObjectivePrize | null };
export type RaceScores = {
  race: RaceTime;
  schools: { school: School; name: Text; points: number; rank: number }[];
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
  recruitingBlocked: Text | null;
  members: { username: string; avatar: string; grade: number; rights: Right[]; since: string }[];
  /** null without the right to recruit. */
  applicants: { username: string; avatar: string; grade: number; since: string }[] | null;
  log: ClassLogLine[];
};

// --- Quests, dialogues and plays ---

export type QuestStep = {
  index: number;
  done: boolean;
  title: Text;
  /** Place of the step, or null when it keeps it secret. */
  place: { id: string; name: Text } | null;
  needs: { item: string; want: number; have: number }[];
  /** All these elements must be gathered in the same play. */
  together: boolean;
  gold: number;
  score: number | null;
  recipe: { name: Text; times: number; made: number } | null;
  /** Action to perform on site, when the player is there. */
  action: { label: Text; possible: boolean } | null;
};
export type QuestView = {
  id: string;
  name: Text;
  /** null when nobody gives it. */
  giver: Text | null;
  text: Text;
  /** True for the followed quest. */
  current: boolean;
  canAbandon: boolean;
  goals: QuestStep[];
  /** True if there are steps left to discover. */
  more: boolean;
  bag: Quantities;
  end: { place: { id: string; name: Text } | null; here: boolean } | null;
};
export type PlayReport = { quest: Text; items: Quantities; done: boolean };
type Choice = { id: string; text: Text };
export type DialogPage = "play" | "quest" | "profile" | "album" | "wheel" | "sponsored" | "messages";
export type DialogView = {
  dialog: string;
  person: Text;
  /** null when the scene goes on without a word. */
  text: Text | null;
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
  offers: { id: string; name: Text; text: Text; daily: boolean }[] | null;
  locked: { id: string; name: Text; reason: Text }[];
};
export type QuestList = { quests: QuestView[]; max: number };
export type Reply = { view: DialogView | null; quest: QuestView | null };

export type Play = {
  id: number;
  place: Text;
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
  gradeName: Text;
  /** Level to validate by choosing a recipe, or null. */
  gradeUp: { name: Text; elements: number; more: number; recipes: { id: string; name: Text; category: string; categoryName: Text; description: Text }[]; schoolRecipe: Text | null } | null;
  /** null without a school */
  school: Text | null;
  schoolClass: { id: number; name: string } | null;
  place: Text;
  /** Why one cannot play here, or null. */
  playBlocked: Text | null;
  /** The next play counts for the Schools' Cup. */
  isCup: boolean;
  quest: { name: Text; ready: boolean; steps: Text[] } | null;
  /** Unread messages. */
  unread: number;
  moderator: boolean;
  /** null if this server has no admin mode. */
  admin: boolean | null;
  energy: number;
  maxEnergy: number;
  activePlay: Play | null;
};
/** What using or throwing an item gave. */
export type ItemUse = { text: Text; items: Quantities };
export type Bag = {
  items: Quantities;
  belt: (string | null)[];
  /** Items set aside for the followed quest, and those its recipe can consume. */
  quest: Quantities;
  questIngredients: Quantities;
};
export type Rank = { id: string; category: Text; level: number; rank: Text; points: number; next: number | null };
export type KnownRecipe = {
  id: string;
  name: Text;
  /** School the recipe comes from. */
  school: string;
  category: Text;
  description: Text;
  flavor: Text | null;
  needs: { item: string; quantity: number }[];
  /** Item created, or null for an effect on the player. */
  result: { item: string; quantity: number } | null;
  uses: number;
  forbidden: boolean;
  /** Lent for the duration of a quest step. */
  lent: boolean;
};
/** Recipes come in no order: the reader's language sorts them. */
export type Grimoire = { total: number; keeper: string | null; ranks: Rank[]; recipes: KnownRecipe[] };
export type CauldronOutcome = Brew & { remark: KeeperRemark | null; view?: DialogView | null };
export type Reputation = { id: string; name: Text; points: number; rank: number; rankName: Text; next: number | null; percent: number };
export type Way = {
  id: string; name: Text;
  /** Movement points from the current place, steps included. */
  cost: number;
  blocked: Text | null;
  /** Dialogue of the one who receives visitors at a closed place. Going there costs no fatigue, for the time of the conversation. */
  visit: string | null;
  /** Previous step of the route: the current place for a neighbor. */
  from: string;
  /** Path drawn from the previous step. */
  road: [number, number][] | null;
};
export type MapPlace = { id: string; name: Text; school: School; position: [number, number]; belt: boolean; rareElements: (string | null)[] };
export type Kingdom = {
  energy: number;
  maxEnergy: number;
  place: {
    id: string;
    name: Text;
    /** null for a place the original game never opened. */
    description: Text | null;
    /** Who the place belongs to, for example « terrain d'Audepint ». */
    ground: Text;
    region: Text;
    /** null for an element the player has not yet discovered here. */
    rareElements: (string | null)[];
    belt: boolean;
    cauldron: boolean;
    /** Forum located here, or null. */
    forum: string | null;
    canRest: boolean;
    playBlocked: Text | null;
  };
  ways: Way[];
  cupPlace: string;
  potions: number;
  canCallChouettex: boolean;
  map: MapPlace[];
  shops: { id: string; name: Text; closed: Text | null }[];
  enrolments: { id: string; name: Text; blocked: Text | null }[];
  leaving: { school: Text; cost: number } | null;
  people: { id: string; name: Text; forQuest: boolean; auto: boolean }[];
  quest: QuestView | null;
  reputations: Reputation[];
  teleporters: { id: string; name: Text; description: Text; readyAt: string | null }[];
};
export type Product = {
  id: string;
  /** Inventory item, or null for a recipe, a collection or a pocket. */
  item: string | null;
  /** Drawing of the article when it is not an item. */
  image: string | null;
  name: Text;
  /** null for an item, which has its own. */
  description: Text | null;
  tokens: number;
  gold: number;
  /** What must be given in exchange, at the Troc Trotteur. */
  wants: { item: string; quantity: number; stock: number }[] | null;
  quantity: number;
  max: number;
  owned: boolean;
  locked: Text | null;
  /** Purchases still possible today, or null if unlimited. */
  left: number | null;
};
export type Shop = {
  id: string;
  name: Text;
  intro: Text;
  place: string;
  face: string | null;
  tokens: number;
  gold: number;
  products: Product[];
  buys: { item: string; lot: number; gold: number; stock: number }[];
};
export type Purchase = { received: Text; shop: Shop };
export type News = {
  /** Like « 2026-12-22 ». */
  day: string;
  /** False for a back issue. */
  today: boolean;
  archives: string[];
  news: { day: string; title: Text; text: Text }[];
  pastCups: { day: string; place: Text; winners: { trophy: Text; school: Text | null }[] }[];
  article: { id: number; rubric: Text; title: string; body: string; author: string; publishedOn: string } | null;
  ads: { id: number; body: string; author: string; className: string | null }[];
  cup: {
    /** Points of each school at the end of each day of the week, in the order of the trophies. */
    days: { school: School; points: number[] }[][];
    place: { id: string; name: Text; position: [number, number] };
    until: string;
    /** Why one does not take part, or null. */
    blocked: Text | null;
    mine: number | null;
    trophies: { id: string; name: Text; rule: Text; perk: Text; holder: Text | null; schools: { school: School; name: Text; points: number }[] }[];
    top: { username: string; school: School; score: number }[];
  };
  troc: { id: string; name: Text };
  boards: { name: Text; place: Text | null; scores: { username: string; school: School; score: number }[] }[];
  zoom: { title: Text; item: string; text: Text };
  recipe: { name: Text; category: Text; description: Text; flavor: Text | null };
  /** Christmas photo drawn at random that day. */
  photo: { username: string; avatar: string; tokens: number; snowballs: number } | null;
  /** Place where the Christmas baubles are hidden, during the festival. */
  balls: Text | null;
};
export type Rankings = {
  places: { id: string; name: Text; school: School }[];
  page: number;
  pages: number;
  missing: string | null;
  scores: { position: number; username: string; school: School; score: number; place: Text; at: string; highlight: boolean }[];
};
export type Contact = { username: string; avatar: string; school: School; gradeName: Text };
export type Photo = { id: number; avatar: string; year: number; at: string; won: boolean };
export type Perks = { pin: boolean; stamps: number; colors: string[]; smileys: { name: string; quantity: number }[] };
/** Where the browser goes to sign in. */
export type SignIn = { url: string };
/** "signIn": the game may write there in the player's name once they sign in again and allow it. */
type Writing = "yes" | "no" | "signIn";
/** A sub-forum of the game in the forum of Eternaltwin. */
export type CommunityForum = { id: string; name: string; topics: number };
export type Community = {
  name: string; url: string; writing: Writing; page: number; pages: number;
  topics: { id: string; title: string; pinned: boolean; locked: boolean; answers: number; lastAuthor: string | null; lastAt: string | null }[];
};
/** `html`: as Eternaltwin wrote it, null for an erased post. To be shown by CommunityText only. */
export type CommunityTopic = {
  id: string; title: string; forum: { id: string; name: string }; url: string; writing: Writing; page: number; pages: number;
  posts: { id: string; url: string; author: string | null; at: string; html: string | null }[];
};
export type CreatedElsewhere = { id: string };
export type ForumList = { id: string; name: Text; description: Text; blocked: Text | null; topics: number; unread: number; lastAt: string | null }[];
export type ForumTopics = {
  id: string;
  name: Text;
  description: Text;
  writeBlocked: Text | null;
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
  forum: { id: string; name: Text };
  page: number;
  pages: number;
  moderator: boolean;
  writeBlocked: Text | null;
  perks: Perks;
  /** A deleted message has no text left. The author is null if their account was deleted. */
  posts: {
    id: number; body: string | null; removedBy: "author" | "moderator" | null; color: string | null; at: string; mine: boolean;
    author: { username: string; avatar: string; title: Text; school: School | null; moderator: boolean } | null;
  }[];
};
/** `plays`: known here, by their name in the game. */
export type Person = { name: string; plays: boolean };
/** A private thread of Eternaltwin. `allowed`: the player lets the game read and write them. */
type ThreadSummary = { id: string; title: string; people: Person[]; unread: number; archived: boolean; lastAt: string };
export type ThreadList = { allowed: boolean; threads: ThreadSummary[]; page: number; pages: number };
/** The last messages, or those before one of them. `html`: see CommunityTopic, null for a hidden message. */
export type Thread = ThreadSummary & { url: string; canWrite: boolean; messages: { number: number; author: Person | null; at: string; html: string | null }[] };
/** `refused`: names of those who do not want this thread. */
export type NewThread = { id: string; refused: string[] };
export type NotificationKind = "FriendRequest" | "FriendAccepted" | "Message" | "MessageHidden" | "ForumReply" | "ForumQuote" | "ActivityLike" | "ActivityComment";
/** `thread`: a private thread, to be read in the game. `url`: the page of Eternaltwin. */
type Notification = { id: string; kind: NotificationKind; actor: Person | null; title: string | null; count: number; at: string; read: boolean; thread: string | null; url: string };
export type NotificationList = { allowed: boolean; items: Notification[]; page: number; pages: number };
export type Unread = { notifications: number; threads: number };
/** A letter from the game, or an old message from a player. */
export type Letter = { id: number; fromGame: boolean; sender: string | null; subject: Text | string; at: string; read: boolean };
export type LetterWithBody = Letter & { body: Text | string };
/** Names of the players this one no longer wants to hear from. */
export type Blacklist = string[];
export type LetterList = { letters: Letter[]; page: number; pages: number };
export type PressItem = {
  id: number;
  kind: "article" | "ad";
  rubric: number | null;
  title: string;
  body: string;
  days: number | null;
  status: "draft" | "submitted" | "accepted" | "refused" | "published";
  /** Old ones are already written. */
  refusal: Text | string | null;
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
  gradeName: Text;
  /** Elements gained on each play. */
  elementsWon: number;
  /** Title chosen by the player. */
  title: { id: string; name: Text } | null;
  goals: { name: Text; value: number; won: { id: string; name: Text }[]; next: number | null }[];
  /** Short note from the player, with their smileys. */
  dedication: string | null;
  collection: { id: string; name: Text; description: Text; image: string }[];
  ranks: Rank[];
  schoolId: string;
  school: Text | null;
  schoolClass: { id: number; name: string } | null;
  reputations: Reputation[];
};

export type Prize = "pyram1" | "pyram3" | "pyram5" | "slot" | "pa" | "recipe" | "elt_earth" | "elt_water" | "elt_fire" | "elt_wind";
export type Wheel = { owls: number };
export type Spin = Wheel & { prize: Prize; text: Text; items: Quantities; hat: boolean };
export type Sponsored = { steps: number[]; friends: { username: string; avatar: string; gradeName: Text; games: number }[] };

export type AdminView = {
  on: boolean; grade: number; maxGrade: number; place: string; places: { id: string; name: Text }[];
  reputations: Record<School, number>; maxReputation: number;
};

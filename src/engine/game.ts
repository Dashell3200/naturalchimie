/**
 * Déroulement d'une partie, porté de Stage.hx, Group.hx et GameMode.hx (Motion Twin).
 * Ce module ne dépend ni de l'affichage, ni de l'horloge, ni de Math.random :
 * le navigateur et le serveur obtiennent le même résultat à partir des mêmes coups.
 */
import { dropOutcome, earlyEffect, landOutcome, nextChoice, pressedOutcome, type Choice, type Context, type Effect, type Outcome } from "./artefacts.ts";
import {
  applyGravity, cellPoints, CHAIN_LENGTH, copyGrid, EMPTY, emptyGrid, HEIGHT, isElement, LIMIT, occupied, parseObject, WIDTH,
  type Cell, type Fall, type Grid, type Placed, type Pos,
} from "./grid.ts";
import { isMet, type Goal } from "./goals.ts";
import {
  blow, digFloor, findMission, hasBlocks, ICE_LIMIT, melt, missionRain, newMission, POINTS_PER_BLOCK, startMode, type Mode, type ModeState,
} from "./modes.ts";
import { createRng, pickWeighted, type Rng } from "./rng.ts";
import { findCollaterals, findMerges, type Merge } from "./transmute.ts";

const START_LEVEL = 3;
const COMBO_BONUS = 10;

/** Un groupe d'éléments, parfois mêlé d'objets gênants, ou un objet seul. */
export type PieceKind = { weight: number } & ({ count: number; mixed: string | null } | { object: string });

export type GameConfig = {
  /** Identifiants des 12 éléments de la chaîne. */
  chain: number[];
  /** Poids de tirage de chaque position de la chaîne. */
  weights: number[];
  pieces: PieceKind[];
  /** Objets magiques emportés à la ceinture. */
  belt: string[];
  /** Vrai si la ceinture est prêtée par une quête : rien n'en revient au joueur. */
  lentBelt?: boolean;
  /** Mode spécial du lieu. */
  mode?: Mode;
  /** Objets déjà posés au début de la partie. */
  grid?: Placed[];
  goal?: Goal;
};

/** De 1 à 4 cases ; à la rotation 0, les deux premières sont en bas, de gauche à droite. */
export type Piece = Cell[];
export type Drop = { col: number; rotation: number };
export type Step =
  | { type: "fall"; falls: Fall[]; grid: Grid }
  | { type: "merge"; merges: Merge[]; destroyed: (Pos & { reward: boolean })[]; changed: Placed[]; grid: Grid }
  | ({ type: "artefact"; by: Placed[]; grid: Grid } & Required<Pick<Outcome, "destroyed" | "moved" | "added" | "changed" | "path">>);

export type GameState = {
  readonly config: GameConfig;
  grid: Grid;
  current: Piece;
  /** Pièces à venir ; la première est affichée. */
  queue: Piece[];
  /** Nombre d'éléments débloqués, 3 au départ. */
  level: number;
  /** Plus haut `level` atteint : les fouilles remettent l'autre à 3 à chaque étage. */
  best: number;
  bonus: number;
  score: number;
  over: boolean;
  effect: Effect | null;
  /** Question en attente : la partie continue après `choose`. */
  choice: Choice | null;
  /** Objets encore disponibles ; null quand la poche est vidée. */
  belt: (string | null)[];
  /** Objets et éléments mis de côté pendant la partie. */
  rewards: Record<string, number>;
  /** Skats et blocs de pyrite détruits, pour les titres. */
  broken: { skats: number; blocks: number };
  mode: ModeState | null;
};

export class Game {
  readonly state: GameState;
  readonly #rng: Rng;
  #combo = 0;
  /** Une mission au plus est remplie par pièce lâchée. */
  #missionMet = false;
  #pending: { id: string; at: Pos; picks: number[] } | null = null;

  constructor(config: GameConfig, seed: string) {
    if (config.chain.length !== CHAIN_LENGTH || config.weights.length !== CHAIN_LENGTH) {
      throw new Error("chaîne invalide");
    }
    this.#rng = createRng(seed);
    this.state = {
      config,
      grid: emptyGrid(),
      current: [],
      queue: [],
      level: START_LEVEL,
      best: START_LEVEL,
      bonus: 0,
      score: 0,
      over: false,
      effect: null,
      choice: null,
      belt: [...config.belt],
      rewards: {},
      broken: { skats: 0, blocks: 0 },
      mode: null,
    };
    for (const { x, y, cell } of config.grid ?? []) this.state.grid[x][y] = cell;
    if (config.mode) {
      const mode = startMode(config.mode, this.#drawElement, this.#rng);
      this.state.mode = mode;
      if (mode.mode === "dig") for (const { x, y, cell } of digFloor(mode, this.#rng)) this.state.grid[x][y] = cell;
    }
    this.state.current = this.#drawPiece(false);
    this.state.queue = [this.#drawPiece(true)];
  }

  drop(drop: Drop): Step[] {
    const s = this.state;
    this.#requireTurn();
    const cells = pieceCells(s.current, drop);
    if (!cells) throw new Error("coup invalide");

    this.#combo = -1;
    this.#missionMet = false;
    const { mode } = s;
    if (mode?.mode === "ice" && cells.length > 1) mode.ice++;
    const [first] = cells;
    if (cells.length === 1 && typeof first.cell === "string") {
      this.#pending = { id: first.cell, at: { x: first.x, y: first.y }, picks: [] };
      const steps = this.#activate();
      if (steps) return steps;
    }
    for (const { x, y, cell } of cells) s.grid[x][y] = cell;
    return this.#settle([]);
  }

  /** Répond à la question posée par un objet magique. */
  choose(option: number): Step[] {
    const { choice } = this.state;
    if (!choice || !this.#pending || !choice.options.includes(option)) throw new Error("choix invalide");
    this.#pending.picks.push(option);
    return this.#activate()!;
  }

  /** Sort un objet de la ceinture : il devient la prochaine pièce. */
  use(slot: number): void {
    const s = this.state;
    this.#requireTurn();
    const id = s.belt[slot];
    if (!id) throw new Error("poche vide");
    s.belt[slot] = null;
    if (id === "RazKroll") s.queue = [this.#drawPiece(false)];
    else s.queue.unshift([id]);
  }

  /** Vrai quand l'objectif de la quête est atteint et que le joueur peut s'arrêter. */
  get canStop(): boolean {
    const { config, over, choice } = this.state;
    return !over && !choice && config.goal !== undefined && isMet(config.goal, this.state);
  }

  stop(): void {
    if (!this.canStop) throw new Error("l'objectif n'est pas atteint");
    this.state.over = true;
  }

  readonly #drawElement = () => pickWeighted(this.#rng, this.#pool());

  #requireTurn() {
    if (this.state.over) throw new Error("partie terminée");
    if (this.state.choice) throw new Error("un choix est attendu");
  }

  #context(): Context {
    return { grid: this.state.grid, chain: this.state.config.chain, rng: this.#rng, drawElement: this.#drawElement };
  }

  /** Joue un objet qui agit au lâcher. Null si l'objet tombe comme une pièce ordinaire. */
  #activate(): Step[] | null {
    const s = this.state;
    const { id, at, picks } = this.#pending!;
    s.choice = nextChoice(id, s.grid, picks);
    if (s.choice) return [];
    this.#pending = null;
    const outcome = dropOutcome(id, at, this.#context(), picks);
    if (!outcome) return null;
    return this.#settle([this.#apply([{ ...at, cell: id }], [outcome])]);
  }

  #apply(by: Placed[], outcomes: Outcome[]): Step {
    const s = this.state;
    const destroyed = [...new Map(outcomes.flatMap((o) => o.destroyed ?? []).map((p) => [`${p.x},${p.y}`, p])).values()];
    const changed = outcomes.flatMap((o) => o.changed ?? []).filter((c) => !destroyed.some((p) => p.x === c.x && p.y === c.y));
    const moved = outcomes.flatMap((o) => o.moved ?? []).map((m) => ({ ...m, cell: s.grid[m.from.x][m.from.y] }));
    const added = outcomes.flatMap((o) => o.added ?? []);

    for (const p of destroyed) {
      this.#countBlock(s.grid[p.x][p.y]);
      s.grid[p.x][p.y] = EMPTY;
    }
    for (const m of moved) s.grid[m.from.x][m.from.y] = EMPTY;
    for (const { to, cell } of moved) s.grid[to.x][to.y] = cell;
    for (const { x, y, cell } of [...added, ...changed]) s.grid[x][y] = cell;
    for (const o of outcomes) {
      o.rewards?.forEach((id) => this.#reward(id));
      if (o.effect) s.effect = o.effect;
    }
    return {
      type: "artefact", by, destroyed, changed, added, path: outcomes.flatMap((o) => o.path ?? []),
      moved: moved.map(({ from, to }) => ({ from, to })), grid: copyGrid(s.grid),
    };
  }

  #reward(id: string) {
    this.state.rewards[id] = (this.state.rewards[id] ?? 0) + 1;
  }

  /** Compte ce qui est détruit. Les blocs comptés de certaines quêtes se ramassent dès qu'ils disparaissent, quelle qu'en soit la cause. */
  #countBlock(cell: Cell) {
    if (cell === "Neutral") this.state.broken.skats++;
    if (typeof cell === "string" && cell.startsWith("Block")) this.state.broken.blocks++;
    if (typeof cell === "string" && cell.startsWith("CountBlock")) this.#reward("CountBlock(1)");
  }

  /** Chutes, déclenchements et transmutations jusqu'à ce que plus rien ne bouge. */
  #settle(steps: Step[]): Step[] {
    const s = this.state;
    let landed = false;
    for (;;) {
      this.#combo++;
      const falls = applyGravity(s.grid);
      if (falls.length) steps.push({ type: "fall", falls, grid: copyGrid(s.grid) });
      if (!landed && this.#missedMission()) {
        landed = true;
        this.#combo--;
        steps.push(this.#apply([], [{ added: missionRain(s.grid, this.#drawElement) }]));
        continue;
      }
      landed = true;
      const step = this.#land(falls) ?? this.#transmute();
      if (!step) break;
      steps.push(step);
    }

    s.bonus += Math.max(this.#combo - 1, 0) * COMBO_BONUS;
    const { mode } = s;
    s.score = s.bonus + (mode?.mode === "dig" ? mode.hits * POINTS_PER_BLOCK : s.grid.flat().reduce<number>((sum, cell) => sum + cellPoints(cell), 0));
    if (mode?.mode === "dig" && !hasBlocks(s.grid)) return this.#nextFloor(steps, mode);
    s.over = s.grid.some((column) => column[LIMIT] !== EMPTY) || (mode?.mode === "ice" && mode.ice > ICE_LIMIT);
    if (mode?.mode === "wind") blow(mode, this.#rng);
    if (!s.over) this.#advance();
    return steps;
  }

  /** Tous les blocs sont brisés : la grille se vide et la chaîne repart de zéro, un étage plus bas. */
  #nextFloor(steps: Step[], dig: Extract<ModeState, { mode: "dig" }>): Step[] {
    const s = this.state;
    const left = occupied(s.grid).map(({ x, y }) => ({ x, y }));
    if (left.length) steps.push(this.#apply([], [{ destroyed: left }]));
    dig.floor++;
    s.level = START_LEVEL;
    steps.push(this.#apply([], [{ added: digFloor(dig, this.#rng) }]));
    s.current = this.#drawPiece(false);
    s.queue = [this.#drawPiece(true)];
    return steps;
  }

  /** Décompte la pièce qui vient de se poser. Vrai quand le temps de la mission est écoulé. */
  #missedMission(): boolean {
    const { mode, current } = this.state;
    if (mode?.mode !== "mission" || current.length < 2) return false;
    if (mode.turns-- > 0) return false;
    mode.done++;
    newMission(mode, this.#drawElement, this.#rng);
    return true;
  }

  #land(falls: Fall[]): Step | null {
    const { grid } = this.state;
    const by: Placed[] = [];
    const outcomes: Outcome[] = [];
    const trigger = (placed: Placed, outcome: Outcome | null) => {
      if (!outcome) return;
      by.push(placed);
      outcomes.push(outcome);
    };
    for (const { x, to, cell } of falls) {
      if (grid[x][to - 1] === "Grenade(1)") trigger({ x, y: to - 1, cell: "Grenade(1)" }, pressedOutcome(grid, { x, y: to - 1 }));
      if (typeof cell === "string") trigger({ x, y: to, cell }, landOutcome(cell, { x, y: to }, this.#context()));
    }
    return outcomes.length ? this.#apply(by, outcomes) : null;
  }

  #transmute(): Step | null {
    const s = this.state;
    const { chain } = s.config;
    const { mode } = s;
    const mission = mode?.mode === "mission" && !this.#missionMet ? findMission(s.grid, mode.wanted) : null;
    const merges = findMerges(s.grid, {
      chain,
      reverse: s.effect?.kind === "reverse",
      double: s.effect?.kind === "double",
      rng: this.#rng,
      corner: mode?.mode === "wind" ? mode.corner : undefined,
      first: mission && { cells: mission, from: s.grid[mission[0].x][mission[0].y], to: `Block(${2 + this.#rng.next(2)})` },
    });
    if (!merges.length) return null;
    const collaterals = findCollaterals(s.grid, chain, merges);

    for (const p of merges.flatMap((m) => m.cells)) s.grid[p.x][p.y] = EMPTY;
    for (const { target, from, to } of merges) {
      s.grid[target.x][target.y] = to;
      if (isElement(from) && isElement(to) && to >= s.level && to < CHAIN_LENGTH) s.level++;
    }
    s.best = Math.max(s.best, s.level);
    for (const c of collaterals) {
      s.grid[c.x][c.y] = c.to ?? EMPTY;
      if (c.reward) this.#reward(c.cell.startsWith("DigReward") ? parseObject(c.cell).arg : c.cell);
      if (c.to === null) this.#countBlock(c.cell);
    }
    if (mode?.mode === "ice") mode.ice = melt(mode.ice);
    if (mode?.mode === "dig") mode.hits += collaterals.filter((c) => c.cell.startsWith("Block")).length;
    if (mode?.mode === "mission" && mission) {
      this.#missionMet = true;
      mode.done++;
      newMission(mode, this.#drawElement, this.#rng);
    }
    return {
      type: "merge",
      merges,
      destroyed: collaterals.filter((c) => c.to === null).map(({ x, y, reward }) => ({ x, y, reward })),
      changed: collaterals.flatMap(({ x, y, to }) => (to === null ? [] : [{ x, y, cell: to }])),
      grid: copyGrid(s.grid),
    };
  }

  #advance() {
    const s = this.state;
    s.current = s.queue.shift()!;
    if (s.effect) {
      const left = s.effect.left - 1;
      // Le daltonisme s'arrête un coup plus tôt : la pièce suivante est tirée d'avance.
      s.effect = left < (s.effect.kind === "same" ? 1 : 0) ? null : { ...s.effect, left };
    }
    s.queue.push(this.#drawPiece(true));
    const early = earlyEffect(s.current[0]);
    if (early) s.queue = [this.#drawPiece(true, early)];
  }

  #pool() {
    return this.state.config.weights.slice(0, Math.min(this.state.level, CHAIN_LENGTH - 1));
  }

  #drawPiece(withObjects: boolean, effect = this.state.effect): Piece {
    const { weights, pieces } = this.state.config;
    const piece = pieces[pickWeighted(this.#rng, pieces.map((p) => (withObjects || "count" in p ? p.weight : 0)))];
    if ("object" in piece) return [piece.object === "Destroyer(null)" ? this.#randomDestroyer() : piece.object];

    const pool = this.#pool();
    const count = effect?.kind === "triple" ? 3 : effect?.kind === "quad" ? 4 : piece.count;
    const only = effect?.kind === "same" ? pickWeighted(this.#rng, pool) : null;
    let mixed = 0;
    return Array.from({ length: count }, (): Cell => {
      let element = 0;
      if (piece.mixed) {
        // Chaque objet déjà tiré rend le suivant moins probable.
        const chance = Math.trunc(weights[0] / (mixed + 1) ** 2);
        element = pickWeighted(this.#rng, [chance, ...pool]) - 1;
        if (element < 0) {
          if (mixed++ === 0 || piece.mixed !== "PolarBomb") return piece.mixed;
          element = pickWeighted(this.#rng, pool);
        }
      } else {
        element = pickWeighted(this.#rng, pool);
      }
      return only ?? element;
    });
  }

  #randomDestroyer(): string {
    const { grid, config } = this.state;
    const ids = [...new Set(occupied(grid).flatMap(({ cell }) => (isElement(cell) ? [config.chain[cell]] : [])))];
    return `Destroyer(${ids.length ? ids[this.#rng.next(ids.length)] : this.#rng.next(4)})`;
  }
}

/** Place de chaque case d'une pièce : colonne relative, puis ligne au-dessus de la plus basse. */
function pieceOffsets(piece: Piece, rotation: number): { dx: number; dy: number; cell: Cell }[] {
  const big = piece.length > 2;
  return piece.map((cell, i) => {
    const even = i % 2 === 0;
    switch (rotation) {
      case 0: return { dx: even ? 0 : 1, dy: i > 1 ? 1 : 0, cell };
      case 1: return { dx: i > 1 ? 1 : 0, dy: even ? 1 : 0, cell };
      case 2: return { dx: even ? 1 : 0, dy: big && i < 2 ? 1 : 0, cell };
      default: return { dx: big && i < 2 ? 1 : 0, dy: even ? 0 : 1, cell };
    }
  });
}

const pieceWidth = (piece: Piece, rotation: number) =>
  piece.length === 1 || (piece.length === 2 && rotation % 2 === 1) ? 1 : 2;
export const maxCol = (piece: Piece, rotation: number) => WIDTH - pieceWidth(piece, rotation);

/** Cases occupées au-dessus de la grille au moment du lâcher, ou null si le coup sort du jeu. */
export function pieceCells(piece: Piece, { col, rotation }: Drop): Placed[] | null {
  const valid = Number.isInteger(col) && Number.isInteger(rotation) && rotation >= 0 && rotation < (piece.length === 1 ? 1 : 4);
  if (!valid || col < 0 || col > maxCol(piece, rotation)) return null;
  return pieceOffsets(piece, rotation).map(({ dx, dy, cell }) => ({ x: col + dx, y: HEIGHT - 2 + dy, cell }));
}

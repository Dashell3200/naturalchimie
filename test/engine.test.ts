import { describe, expect, it } from "vitest";
import { earlyEffect } from "../src/engine/artefacts.ts";
import { Game, maxCol, pieceCells, type GameConfig, type Piece } from "../src/engine/game.ts";
import { cellPoints, EMPTY, HEIGHT, LIMIT, WIDTH, type Cell } from "../src/engine/grid.ts";
import { encodeChoice, encodeDrop, encodeUse, playAction, replay } from "../src/engine/replay.ts";

const config: GameConfig = {
  chain: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  weights: [18, 18, 18, 18, 12, 8, 7, 5, 4, 1, 1, 0],
  pieces: [{ count: 2, mixed: null, weight: 4500 }, { count: 2, mixed: "Neutral", weight: 500 }],
  belt: [],
};
const seed = "00112233445566778899aabbccddeeff";

/** Prépare une grille à partir de colonnes lues du bas vers le haut. */
function setup(columns: Cell[][], current: Piece) {
  const game = new Game(config, seed);
  columns.forEach((cells, x) => cells.forEach((cell, y) => (game.state.grid[x][y] = cell)));
  game.state.current = current;
  return game;
}

function playRandomly(seedHex: string) {
  const game = new Game(config, seedHex);
  let drops = "";
  for (let i = 0; !game.state.over; i++) {
    const rotation = (i * 7) % 4;
    const drop = { rotation, col: (i * 5) % (maxCol(game.state.current, rotation) + 1) };
    drops += encodeDrop(drop);
    game.drop(drop);
  }
  return { game, drops };
}

describe("transmutation", () => {
  it("fusionne trois éléments dans la case la plus basse, puis la plus à gauche", () => {
    const game = setup([[], [0]], [0, 0]);
    game.drop({ col: 2, rotation: 0 });
    expect(game.state.grid[1][0]).toBe(1);
    expect(game.state.grid[2][0]).toBe(EMPTY);
    expect(game.state.grid[3][0]).toBe(EMPTY);
    expect(game.state.score).toBe(3);
  });

  it("ne fusionne pas deux éléments, ni des éléments en diagonale", () => {
    const game = setup([[0], [1, 0]], [2, 0]);
    game.drop({ col: 4, rotation: 0 });
    expect(game.state.grid[0][0]).toBe(0);
    expect(game.state.score).toBe(1 + 3 + 1 + 9 + 1);
  });

  it("enchaîne les réactions et ajoute 10 points par réaction après la première", () => {
    const game = setup([[1], [1]], [0, 0]);
    game.state.grid[2][0] = 0;
    // Les trois 0 donnent un 1 en colonne 2, qui rejoint les deux 1 voisins.
    const steps = game.drop({ col: 3, rotation: 0 });
    expect(steps.filter((s) => s.type === "merge")).toHaveLength(2);
    expect(game.state.grid[0][0]).toBe(2);
    expect(game.state.score).toBe(9 + 10);
  });

  it("ne transmute jamais le dernier élément de la chaîne", () => {
    const game = setup([[11], [11], [11]], [0, 1]);
    game.drop({ col: 4, rotation: 0 });
    expect(game.state.grid.slice(0, 3).map((c) => c[0])).toEqual([11, 11, 11]);
  });

  it("détruit les blocs neutres voisins d'une transmutation, et eux seuls", () => {
    const game = setup([["Neutral"], [0], [], [], [], ["Neutral"]], [0, 0]);
    game.drop({ col: 2, rotation: 0 });
    expect(game.state.grid[0][0]).toBe(EMPTY);
    expect(game.state.grid[5][0]).toBe("Neutral");
  });

  it("débloque l'élément suivant quand il est créé pour la première fois", () => {
    const game = setup([[2], [2]], [2, 0]);
    expect(game.state.level).toBe(3);
    game.drop({ col: 2, rotation: 0 });
    expect(game.state.level).toBe(4);
  });
});

describe("pièce", () => {
  it("tourne dans le même ordre que le jeu d'origine", () => {
    const at = (rotation: number) => pieceCells([1, 2], { col: 2, rotation })!.map((c) => [c.cell, c.x - 2, c.y - (HEIGHT - 2)]);
    expect(at(0)).toEqual([[1, 0, 0], [2, 1, 0]]);
    expect(at(1)).toEqual([[1, 0, 1], [2, 0, 0]]);
    expect(at(2)).toEqual([[1, 1, 0], [2, 0, 0]]);
    expect(at(3)).toEqual([[1, 0, 0], [2, 0, 1]]);
  });

  it("refuse les coups hors de la grille", () => {
    expect(pieceCells([0, 0], { col: WIDTH - 1, rotation: 0 })).toBeNull();
    expect(pieceCells([0, 0], { col: WIDTH - 1, rotation: 1 })).not.toBeNull();
    for (const letter of ["F", "R", "Y", "@", "a"]) expect(() => playAction(setup([], [0, 0]), letter)).toThrow();
  });
});

describe("fin de partie", () => {
  it("s'arrête quand un élément reste au-dessus de la limite", () => {
    const column = [0, 1, 0, 1, 0, 1];
    const game = setup([column], [2, 3]);
    game.drop({ col: 0, rotation: 1 });
    expect(game.state.grid[0][LIMIT]).toBe(2);
    expect(game.state.over).toBe(true);
    expect(() => game.drop({ col: 0, rotation: 0 })).toThrow("partie terminée");
  });

  it("continue si une réaction fait repasser sous la limite", () => {
    const game = setup([[0, 1, 0, 1, 0, 2]], [2, 2]);
    game.drop({ col: 0, rotation: 1 });
    expect(game.state.over).toBe(false);
  });
});

describe("objets magiques", () => {
  const bottom = (game: Game) => game.state.grid.map((column) => column.filter((c) => c !== EMPTY));
  /** Lâche un objet seul dans une colonne, puis répond à ses questions. */
  function useObject(id: string, columns: Cell[][], col = 0, choices: number[] = []) {
    const game = setup(columns, [id]);
    game.drop({ col, rotation: 0 });
    for (const choice of choices) game.choose(choice);
    return game;
  }

  it.each([
    ["Dynamit(0)", [[0], [1, 5], [2]], 0, [[0], [1], [2]]],
    ["Dynamit(1)", [[0, 1], [1, 5]], 0, [[], [1, 5]]],
    ["Dynamit(2)", [[0], [1, 5], [2]], 0, [[], [1], [2]]],
    ["Alchimoth", [[4], [1, 4], [2]], 0, [[], [1], [2]]],
    ["Grenade(0)", [[0, 1], [2]], 0, [[0], [2]]],
    ["Skater", [[4], [1, 4]], 0, [["Neutral"], [1, "Neutral"]]],
    ["Destroyer(5)", [[5, 1], [2, 5]], 3, [[1], [2]]],
    ["Detartrage", [[0, 1], [2], [], [], [3], [4]], 2, [[], [2], [], [], [3], []]],
    ["PearGrain(0)", [[0, 1, 2], [3, 4]], 0, [[2, 1, 0], [3, 4]]],
    ["PearGrain(1)", [[0, 1, 2], [3, 4]], 0, [[2, 1, 0], [4, 3]]],
  ] as [string, Cell[][], number, Cell[][]][])("%s", (id, before, col, after) => {
    expect(bottom(useObject(id, before, col)).slice(0, after.length)).toEqual(after);
  });

  it.each([
    ["Tejerkatum", [[0, 1], [2, 3]], [0], [[1], [3]]],
    ["Pistonide", [[0, 1, 2], [3, 4]], [0], [[1, 2, 0], [4, 3]]],
    ["Teleport", [[0, 1], [], [5]], [2, 0], [[5], [], [0, 1]]],
    ["Grenade(2)", [[0, 1, 2], [3]], [0, 1], [[0, 2], [3]]],
    ["Slide(0)", [[0], [1], [2], [3], [4], [5]], [0, 1], [[5], [0], [1], [2], [3], [4]]],
    ["Slide(1)", [[0, 1, 2]], [0, 1], [[2, 0, 1]]],
  ] as [string, Cell[][], number[], Cell[][]][])("%s attend un choix du joueur", (id, before, choices, after) => {
    const game = setup(before, [id]);
    game.drop({ col: 0, rotation: 0 });
    expect(game.state.choice).toMatchObject({ by: id });
    expect(() => game.drop({ col: 0, rotation: 0 })).toThrow("un choix est attendu");
    expect(() => game.choose(10)).toThrow("choix invalide");
    expect(bottom(useObject(id, before, 0, choices)).slice(0, after.length)).toEqual(after);
    expect(game.state.over).toBe(false);
  });

  it("ne demande rien quand la grille est vide", () => {
    for (const id of ["Tejerkatum", "Pistonide", "Wombat", "Grenade(2)", "Slide(0)", "Slide(1)", "Patchinko"]) {
      const game = useObject(id, []);
      expect(game.state.choice).toBeNull();
      expect(game.state.grid.flat().every((c) => c === EMPTY)).toBe(true);
    }
  });

  it("Protoplop ajoute une ligne, et sa version 2 évite les colonnes pleines", () => {
    const full = [5, 6, 5, 6, 5, 6, 5];
    expect(bottom(useObject("Protoplop(1)", [full])).map((c) => c.length)[0]).toBe(LIMIT);
    expect(useObject("Protoplop(1)", [full]).state.over).toBe(false);
    expect(useObject("Protoplop(0)", [full]).state.over).toBe(true);
  });

  it("le wombat sort toujours par la droite et ne laisse aucun trou", () => {
    for (let line = 0; line < 4; line++) {
      const game = setup(Array.from({ length: 6 }, (_, x) => [x, x + 1, x, x + 1]), ["Wombat"]);
      game.drop({ col: 0, rotation: 0 });
      const [step] = game.choose(line);
      const path = step.type === "artefact" ? step.path : [];
      expect(path[0]).toEqual({ x: 0, y: line });
      expect(path.at(-1)!.x).toBe(WIDTH - 1);
    }
  });

  it("la bombe polarisée attend sa jumelle, puis détruit ce qui les sépare", () => {
    const game = setup([["PolarBomb"], [1], [2], [], [5]], ["PolarBomb"]);
    game.drop({ col: 3, rotation: 0 });
    expect(bottom(game)).toEqual([[], [], [], [], [5], []]);
    expect(bottom(useObject("PolarBomb", [[1], [2]]))[0]).toEqual([1, "PolarBomb"]);
  });

  it("le charcleur à retardement explose quand on appuie dessus", () => {
    const game = setup([[1], [2, "Grenade(1)"], [3], [4]], [5, 6]);
    game.drop({ col: 1, rotation: 1 });
    // Tout saute autour, sauf la pièce qui a appuyé et la colonne plus loin.
    expect(bottom(game).slice(0, 4)).toEqual([[], [6, 5], [], [4]]);
  });

  it("la main du mentor et le patchinkrop mettent un élément de côté", () => {
    const hand = useObject("MentorHand", [[0, 7]]);
    expect(hand.state.rewards).toEqual({ "Elt(7)": 1 });
    expect(bottom(hand)[0]).toEqual([0]);
    expect(useObject("Patchinko", [[6]]).state.rewards).toEqual({ "Elt(6)": 1 });
    expect(useObject("MentorHand", [["Neutral"]]).state.rewards).toEqual({});
  });

  it("les blocs de pyrite s'usent d'un cran par réaction voisine", () => {
    const game = setup([["Block(2)"], [0], [], ["Block(1)"]], [0, 0]);
    game.drop({ col: 1, rotation: 1 });
    expect(game.state.grid[0][0]).toBe("Block(1)");
    expect(game.state.grid[3][0]).toBe("Block(1)");
  });

  it("un Catz voisin d'une réaction est ramassé", () => {
    const game = setup([["Catz"], [0]], [0, 0]);
    game.drop({ col: 1, rotation: 1 });
    expect(game.state.grid[0][0]).toBe(EMPTY);
    expect(game.state.rewards).toEqual({ Catz: 1 });
  });

  it("la bouteille vide se remplit avec les bons éléments, puis se ramasse", () => {
    const milk = { ...config, chain: [0, 1, 2, 3, 4, 5, 6, 7, 12, 13, 14, 15] };
    const game = new Game(milk, seed);
    game.state.grid[0].splice(0, 2, 6, 6);
    game.state.grid[1][0] = 9; // élément 13
    game.state.current = ["Empty"];
    game.drop({ col: 1, rotation: 0 });
    expect(game.state.grid[0][0]).toBe("QuestObj(milk)");
    game.state.grid[1][0] = 0;
    game.state.current = [0, 0];
    game.drop({ col: 1, rotation: 1 });
    expect(game.state.rewards).toEqual({ "QuestObj(milk)": 1 });
  });

  it("la réglisse de Delorean inverse la chaîne pendant 4 coups", () => {
    const game = useObject("Delorean(0)", []);
    game.state.grid[0].splice(0, 2, 5, 5);
    game.state.current = [5, 9];
    game.drop({ col: 1, rotation: 0 });
    expect(game.state.grid[0][0]).toBe(4);
    for (let i = 0; i < 3; i++) {
      expect(game.state.effect).not.toBeNull();
      game.state.current = [0, 7];
      game.drop({ col: 4, rotation: 1 });
    }
    expect(game.state.effect).toBeNull();
  });

  it("le Dollyxir donne deux éléments", () => {
    const game = useObject("Dollyxir(0)", []);
    game.state.grid[0].splice(0, 1, 0);
    game.state.current = [0, 0];
    game.drop({ col: 1, rotation: 0 });
    expect(game.state.grid[0][0]).toBe(1);
    expect([0, 1]).toContain(game.state.grid[1][0]);
  });

  it.each([["Dalton", 5, 2], ["Jeseleet(0)", 6, 3], ["Jeseleet(1)", 6, 4]])("%s change %i pièces", (id, count, size) => {
    const game = setup([], [2, 5]);
    game.state.queue = [[id]];
    game.drop({ col: 0, rotation: 0 });
    expect(earlyEffect(game.state.current[0])).not.toBeNull();
    let changed = 0;
    game.drop({ col: 0, rotation: 0 });
    for (; changed < 20; changed++) {
      const { current } = game.state;
      if (current.length !== size || (id === "Dalton" && current[0] !== current[1])) break;
      game.state.grid.forEach((column) => column.fill(EMPTY));
      game.drop({ col: 0, rotation: 0 });
    }
    expect(changed).toBeGreaterThanOrEqual(count);
    if (id !== "Dalton") expect(changed).toBe(count);
  });

  it("la ceinture sert une fois, passe devant la prochaine pièce, et le RazKröll la remplace", () => {
    const game = new Game({ ...config, belt: ["Dynamit(1)", "RazKroll"] }, seed);
    const [next] = game.state.queue;
    game.use(0);
    expect(game.state.queue).toEqual([["Dynamit(1)"], next]);
    expect(() => game.use(0)).toThrow("poche vide");
    game.use(1);
    expect(game.state.queue).toHaveLength(1);
    expect(game.state.queue[0]).toHaveLength(2);
    expect(game.state.belt).toEqual([null, null]);
  });
});

describe("rejeu", () => {
  it("retrouve exactement la partie jouée", () => {
    for (let i = 0; i < 200; i++) {
      const seedHex = (i * 0x9e3779b1).toString(16).padStart(32, "0");
      const { game, drops } = playRandomly(seedHex);
      const { config: _, ...state } = replay(config, seedHex, drops).state;
      expect(game.state).toMatchObject(state);
    }
  });

  it("garde une grille cohérente : aucun trou, aucune réaction en attente", () => {
    const { game } = playRandomly(seed);
    for (const column of game.state.grid) {
      const top = column.findLastIndex((c) => c !== EMPTY);
      expect(column.slice(0, top + 1)).not.toContain(EMPTY);
    }
    const points = game.state.grid.flat().reduce<number>((sum, c) => sum + cellPoints(c), 0);
    expect(game.state.score).toBe(points + game.state.bonus);
  });

  it("rejoue à l'identique des parties pleines d'objets, de choix et de poches vidées", () => {
    const objects = [
      "Alchimoth", "Dynamit(0)", "Dynamit(1)", "Dynamit(2)", "Protoplop(0)", "Protoplop(1)", "PearGrain(0)", "PearGrain(1)", "Jeseleet(0)",
      "Jeseleet(1)", "Dollyxir(0)", "Dollyxir(1)", "Delorean(0)", "Delorean(1)", "Detartrage", "Grenade(0)", "Grenade(1)", "Grenade(2)",
      "Teleport", "Tejerkatum", "Pistonide", "PolarBomb", "Dalton", "Wombat", "MentorHand", "Patchinko", "Slide(0)", "Slide(1)", "Skater",
      "Destroyer(null)", "Catz", "Empty",
    ];
    const full: GameConfig = {
      ...config,
      belt: ["RazKroll", "Teleport", "Dalton", "Empty"],
      pieces: [
        ...config.pieces,
        { count: 3, mixed: null, weight: 500 },
        ...["PolarBomb", "Block(1)", "Block(4)"].map((mixed) => ({ count: 2, mixed, weight: 500 })),
        ...objects.map((object) => ({ object, weight: 150 })),
      ],
    };
    const played = new Set<Cell>();
    for (let i = 0; i < 400; i++) {
      const seedHex = (i * 0x9e3779b1 + 7).toString(16).padStart(32, "0");
      const game = new Game(full, seedHex);
      let actions = "";
      for (let n = i; !game.state.over && actions.length < 600; n = (n * 31 + 11) % 100003) {
        const { choice, current, belt } = game.state;
        let action;
        if (choice) action = encodeChoice(choice.options[n % choice.options.length]);
        else if (n % 9 === 0 && belt[n % 4]) action = encodeUse(n % 4);
        else {
          const rotation = current.length === 1 ? 0 : n % 4;
          action = encodeDrop({ rotation, col: n % (maxCol(current, rotation) + 1) });
          if (current.length === 1) played.add(current[0]);
        }
        const steps = playAction(game, action);
      const { config: _, ...state } = replay(config, seedHex, drops).state;
      expect(game.state).toMatchObject(state);
    }
  });

  it("garde une grille cohérente : aucun trou, aucune réaction en attente", () => {
    const { game } = playRandomly(seed);
    for (const column of game.state.grid) {
      const top = column.findLastIndex((c) => c !== EMPTY);
      expect(column.slice(0, top + 1)).not.toContain(EMPTY);
    }
    const points = game.state.grid.flat().reduce<number>((sum, c) => sum + cellPoints(c), 0);
    expect(game.state.score).toBe(points + game.state.bonus);
  });

  it("rejoue à l'identique des parties pleines d'objets, de choix et de poches vidées", () => {
    const objects = [
      "Alchimoth", "Dynamit(0)", "Dynamit(1)", "Dynamit(2)", "Protoplop(0)", "Protoplop(1)", "PearGrain(0)", "PearGrain(1)", "Jeseleet(0)",
      "Jeseleet(1)", "Dollyxir(0)", "Dollyxir(1)", "Delorean(0)", "Delorean(1)", "Detartrage", "Grenade(0)", "Grenade(1)", "Grenade(2)",
      "Teleport", "Tejerkatum", "Pistonide", "PolarBomb", "Dalton", "Wombat", "MentorHand", "Patchinko", "Slide(0)", "Slide(1)", "Skater",
      "Destroyer(null)", "Catz", "Empty",
    ];
    const full: GameConfig = {
      ...config,
      belt: ["RazKroll", "Teleport", "Dalton", "Empty"],
      pieces: [
        ...config.pieces,
        { count: 3, mixed: null, weight: 500 },
        ...["PolarBomb", "Block(1)", "Block(4)"].map((mixed) => ({ count: 2, mixed, weight: 500 })),
        ...objects.map((object) => ({ object, weight: 150 })),
      ],
    };
    const played = new Set<Cell>();
    for (let i = 0; i < 400; i++) {
      const seedHex = (i * 0x9e3779b1 + 7).toString(16).padStart(32, "0");
      const game = new Game(full, seedHex);
      let actions = "";
      for (let n = i; !game.state.over && actions.length < 600; n = (n * 31 + 11) % 100003) {
        const { choice, current, belt } = game.state;
        let action;
        if (choice) action = encodeChoice(choice.options[n % choice.options.length]);
        else if (n % 9 === 0 && belt[n % 4]) action = encodeUse(n % 4);
        else {
          const rotation = current.length === 1 ? 0 : n % 4;
          action = encodeDrop({ rotation, col: n % (maxCol(current, rotation) + 1) });
          if (current.length === 1) played.add(current[0]);
        }
        const steps = playAction(game, action);
        if (steps.length) expect(steps.at(-1)!.grid).toEqual(game.state.grid);
        actions += action;
        for (const column of game.state.grid) expect(column.slice(0, column.findLastIndex((c) => c !== EMPTY) + 1)).not.toContain(EMPTY);
      }
      const { config: _, ...state } = replay(full, seedHex, actions).state;
      expect(game.state).toMatchObject(state);
    }
    for (const id of objects.filter((o) => o !== "Destroyer(null)")) expect(played).toContain(id);
  });

  it("reste stable : ce résultat figé change si une règle change", () => {
    const { game, drops } = playRandomly(seed);
    expect({ drops: drops.length, score: game.state.score, level: game.state.level }).toMatchInlineSnapshot(`
      {
        "drops": 13,
        "level": 3,
        "score": 102,
      }
    `);
  });

  it("n'ajoute que des éléments débloqués, avec des blocs neutres de temps en temps", () => {
    const seen = new Set<Cell>();
    for (let i = 0; i < 300; i++) {
      const { state } = new Game(config, i.toString(16).padStart(32, "0"));
      for (const cell of [...state.current, ...state.queue[0]]) seen.add(cell);
    }
    expect([...seen].sort()).toEqual([0, 1, 2, "Neutral"]);
  });
});

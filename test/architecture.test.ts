/** Rules the code must keep as it grows. They read the imports, never run them. See docs/architecture.md. */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, posix } from "node:path";
import { describe, expect, it } from "vitest";

const listFiles = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = `${folder}/${entry.name}`;
    return entry.isDirectory() ? listFiles(path) : /\.tsx?$/.test(path) ? [path] : [];
  });
const files = ["common/src", "server/src", "client/src", "tools"].flatMap(listFiles);
const sources = new Map(files.map((file) => [file, readFileSync(file, "utf8")]));

/** Every import counts, type-only ones included: a type that travels both ways ties two modules just as much. */
const IMPORT = /(?:^|\n)\s*(?:import|export)\s(?:[^;"]*?\sfrom\s+)?"([^"]+)"|\bimport\("([^"]+)"\)/g;
const imports = new Map(
  files.map((file) => [
    file,
    [...sources.get(file)!.matchAll(IMPORT)].map((m) => m[1] ?? m[2]).map((path) => (path.startsWith(".") ? posix.join(dirname(file), path) : path.replace(/^@naturalchimie\/common\/(data\/)?/, (_, data) => `common/${data ?? "src/"}`))),
  ]),
);

type Layer = "engine" | "shared" | "server" | "client" | "tools";
const layerOf = (file: string): Layer => {
  const [root, , folder] = file.split("/");
  return root !== "common" ? (root as Layer) : folder === "engine" ? "engine" : "shared";
};
/** What each layer may import, itself aside. Data files are open to all. */
const MAY_IMPORT: Record<Layer, Layer[]> = {
  engine: [],
  shared: ["engine"],
  server: ["engine", "shared"],
  client: ["engine", "shared"],
  tools: ["engine", "shared", "server"],
};

/** Groups of modules that need each other, directly or not. */
function findCycles(): string[][] {
  const cycles: string[][] = [];
  const order = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const visit = (file: string) => {
    order.set(file, order.size);
    low.set(file, order.get(file)!);
    stack.push(file);
    for (const next of imports.get(file)!) {
      if (!imports.has(next)) continue;
      if (!order.has(next)) visit(next);
      if (stack.includes(next)) low.set(file, Math.min(low.get(file)!, low.get(next)!));
    }
    if (low.get(file) !== order.get(file)) return;
    const group = stack.splice(stack.indexOf(file));
    if (group.length > 1) cycles.push(group.sort());
  };
  for (const file of files) if (!order.has(file)) visit(file);
  return cycles;
}

describe("architecture", () => {
  it("sees the imports", () => {
    expect(imports.get("server/src/wallet.ts")).toContain("server/src/counters.ts");
  });

  it("has no dependency cycle", () => {
    expect(findCycles()).toEqual([]);
  });

  it("only lets layers import the ones below them", () => {
    const wrong = files.flatMap((file) =>
      imports.get(file)!.filter((path) => imports.has(path) && layerOf(path) !== layerOf(file) && !MAY_IMPORT[layerOf(file)].includes(layerOf(path))).map((path) => `${file} -> ${path}`),
    );
    expect(wrong).toEqual([]);
  });

  it("keeps the engine deterministic and free of libraries", () => {
    const engine = files.filter((file) => layerOf(file) === "engine");
    expect(engine.filter((file) => /Math\.random\(|\bDate[.(]|\bdocument\.|\bwindow\./.test(sources.get(file)!))).toEqual([]);
    expect(engine.flatMap((file) => imports.get(file)!.filter((path) => !path.startsWith("common/src/engine/")))).toEqual([]);
  });

  it("reads the time zone and the length of a day in one place", () => {
    const home = "server/src/calendar.ts";
    expect(files.filter((file) => file !== home && layerOf(file) === "server" && /Europe\/Paris|AT TIME ZONE|3_600_000|60 \* 60 \* 1000/.test(sources.get(file)!))).toEqual([]);
  });

  it("reads the environment in config.ts only", () => {
    expect(files.filter((file) => layerOf(file) !== "tools" && /process\.env/.test(sources.get(file)!))).toEqual(["server/src/config.ts"]);
  });

  it("asks who the player is on every route, those open to visitors aside", () => {
    const routes = files.filter((file) => layerOf(file) === "server" && file !== "server/src/routes.ts")
      .flatMap((file) => sources.get(file)!.split(/(?=\bapp\.(?:get|post|put|patch|delete)\()/).slice(1));
    expect(routes.length).toBeGreaterThan(100);
    const open = routes.filter((route) => !/\b(?:as(?:Player|Admin|Member)(?:<[^(]*>)?|requireUser)\(/.test(route)).map((route) => /"([^"]+)"/.exec(route)![1]);
    expect(open.sort()).toEqual(["/api/auth/callback", "/api/auth/events", "/api/auth/login", "/api/auth/logout", "/api/auth/register", "/api/auth/start", "/api/avatars/:frame/:face", "/api/players/:username"]);
  });

  it("logs through the server's log, or for a developer in the browser's console", () => {
    const logging = files.filter((file) => layerOf(file) !== "tools" && /\bconsole\.|\.log\.(?:info|warn|error|debug)\(/.test(sources.get(file)!));
    // moderator.ts is a command, which answers in the terminal.
    expect(logging.sort()).toEqual(["client/src/game/board.ts", "client/src/main.tsx", "server/src/app.ts", "server/src/main.ts", "server/src/moderator.ts", "server/src/signIn.ts"]);
  });

  it("gives each shared table a single writer", () => {
    const WRITERS: Record<string, string[]> = {
      belongings: ["belongings"],
      counters: ["counters"],
      forum_perks: ["forumPerks"],
      gifts: ["gifts", "giftDelivery"],
      // The admin stock is written in bulk, and reputations have their own ledger lines.
      ledger: ["wallet", "schools", "asPlayer"],
      inventory_items: ["wallet", "asPlayer"],
      reputations: ["schools"],
      // The race doubles the points of a play already finished.
      plays: ["plays", "classRace"],
      player_quests: ["quests"],
      quests_done: ["quests"],
      sessions: ["auth"],
      users: ["accounts", "moderator"],
      identities: ["accounts", "playerTokens", "statistics", "dev/passwords"],
    };
    const wrong = Object.entries(WRITERS).flatMap(([table, writers]) =>
      files.filter((file) => layerOf(file) !== "tools" && new RegExp(`(INSERT INTO|DELETE FROM|UPDATE) ${table}\\b`).test(sources.get(file)!)).filter((file) => !writers.some((name) => file === `server/src/${name}.ts`)).map((file) => `${file} writes ${table}`),
    );
    expect(wrong).toEqual([]);
  });

  it("talks to the outside through eternaltwin.ts only", () => {
    expect(files.filter((file) => layerOf(file) === "server" && /\bfetch\(|from "(?:node:https?|undici)"/.test(sources.get(file)!.replace(/^import type .*$/gm, "")))).toEqual(["server/src/eternaltwin.ts"]);
    expect(files.filter((file) => layerOf(file) === "server" && /translation\//.test(sources.get(file)!))).toEqual(["server/src/statistics.ts"]);
  });

  it("changes the player's balances in the wallet only", () => {
    const writers = files.filter((file) => /UPDATE players SET (?:\$\{|[^"`]*\b(?:gold|tokens|xp) = )/.test(sources.get(file)!));
    expect(writers.sort()).toEqual(["server/src/asPlayer.ts", "server/src/wallet.ts"]);
  });

  it("writes request schemas with routes.ts, which gives them their type", () => {
    const home = "server/src/routes.ts";
    expect(files.filter((file) => file !== home && layerOf(file) === "server" && /additionalProperties|type: "object"|\bBody: \{|\bParams: \{|\bQuerystring: \{/.test(sources.get(file)!))).toEqual([]);
  });

  it("answers with the types of contract.ts, never with shapes of the browser's own", () => {
    const answers = files.filter((file) => layerOf(file) === "client").flatMap((file) => [...sources.get(file)!.matchAll(/\b(?:api|useApi)<(\w+|\{)/g)].map(([, type]) => type));
    const described = sources.get("common/src/contract.ts")!;
    expect(answers.filter((type) => type !== "T" && !described.includes(`export type ${type} =`))).toEqual([]);
    const server = files.filter((file) => layerOf(file) === "server").map((file) => sources.get(file)!.replace(/^import .*$|\/\*[\s\S]*?\*\/|\/\/ .*$/gm, "")).join("\n");
    expect(answers.filter((type) => type !== "T" && !new RegExp(`\\b${type}\\b`).test(server))).toEqual([]);
  });

  it("installs in each module what it imports, and nothing else", () => {
    for (const module of ["common", "server", "client"]) {
      // What is only for development must not be installed in production.
      const packages = files.filter((file) => file.startsWith(`${module}/`) && !file.startsWith(`${module}/src/dev/`)).flatMap((file) => imports.get(file)!)
        .filter((path) => !/^node:|\.(?:ts|tsx|json|css)$/.test(path))
        .map((path) => path.split("/").slice(0, path.startsWith("@") ? 2 : 1).join("/"));
      const { dependencies = {} } = JSON.parse(readFileSync(`${module}/package.json`, "utf8"));
      expect(Object.keys(dependencies).filter((name) => name !== "@naturalchimie/common").sort(), module).toEqual([...new Set(packages)].sort());
    }
  });

  it("reaches what is for development only through an import a production build drops", () => {
    const isDev = (file: string) => /^(?:client|server)\/src\/dev\//.test(file);
    const reaching = files.filter((file) => !isDev(file) && imports.get(file)!.some(isDev));
    expect(reaching.sort()).toEqual(["client/src/pages/Welcome.tsx", "server/src/app.ts"]);
    expect(sources.get("client/src/pages/Welcome.tsx")).toContain(`import.meta.env.MODE === "development" ? lazy(() => import("../dev/`);
    expect(sources.get("server/src/app.ts")).toContain(`if (config.passwords) (await import("./dev/`);
    expect(readFileSync("server/Dockerfile.dockerignore", "utf8").split(/\r?\n/)).toEqual(expect.arrayContaining(["server/src/dev", "client/src/dev"]));
  });

  it("names the type of every answer the browser reads", () => {
    expect(files.filter((file) => layerOf(file) === "client" && /[=?:(]\s*await api\(/.test(sources.get(file)!))).toEqual([]);
  });

  it("runs actions, shows errors and writes dates through the client's shared helpers", () => {
    const client = files.filter((file) => layerOf(file) === "client");
    const using = (pattern: RegExp, ...homes: string[]) => client.filter((file) => pattern.test(sources.get(file)!) && !homes.includes(file));
    expect(using(/className="error">\{/, "client/src/requests.tsx")).toEqual([]);
    expect(using(/\bsetBusy\(/, "client/src/requests.tsx")).toEqual([]);
    expect(using(/toLocale(?:Date|Time)?String\(|DateTimeFormat|NumberFormat/, "client/src/dates.ts", "client/src/i18n.tsx")).toEqual([]);
    expect(using(/`\/joueur\//, "client/src/community.tsx")).toEqual([]);
  });

  it("names the palette's colors by their variable", () => {
    const css = readFileSync("client/src/style.css", "utf8");
    const [palette] = /:root \{[^}]*\}/.exec(css)!;
    const colors = [...palette.matchAll(/--[\w-]+: (#\w+);/g)].map(([, color]) => color);
    expect(colors.length).toBeGreaterThan(5);
    expect(colors.filter((color) => new RegExp(`${color}\\b`, "i").test(css.replace(palette, "")))).toEqual([]);
  });

  it("writes each small rule once", () => {
    const homes: [RegExp, string][] = [
      [/\^Elt\\\(/, "server/src/items.ts"],
      [/\[randomInt\(\w+\.length\)\]/, "server/src/random.ts"],
      [/createHash\("sha256"\)\.update\(.*digest\("hex"\)/, "server/src/random.ts"],
      [/, -n\]/, "common/src/quantities.ts"],
      [/"(?:gucaul|kirvie|chouet)"/, "common/src/landmarks.ts"],
      [/SELECT \* FROM players WHERE user_id = \$1"|DELETE FROM conversations|SET face\[/, "server/src/player.ts"],
      [/UPDATE classes SET (?:gold|\w+_reputation|\$\{)/, "server/src/classes.ts"],
      [/Math\.max\(1, Math\.ceil/, "common/src/paging.ts"],
      [/SELECT id, username FROM users WHERE lower\(username\) = lower\(\$1\)"/, "server/src/player.ts"],
    ];
    expect(homes.flatMap(([pattern, home]) => files.filter((file) => file !== home && !file.startsWith("tools/") && pattern.test(sources.get(file)!)))).toEqual([]);
  });

  it("exports only what another module uses", () => {
    /** Reached by a dynamic import, or through `export *`. */
    const ELSEWHERE = ["server/src/main.ts", "server/src/dev/passwords.ts", "client/src/game/demo.ts", "client/src/game/curves.ts", "client/src/App.tsx"];
    const readers = [...sources, ...listFiles("test").map((file) => [file, readFileSync(file, "utf8")] as const)];
    const taken = readers.flatMap(([file, source]) =>
      [...source.matchAll(/import [^;"]*?\{([^}]*)\}[^;"]*?from "((?:\.|@naturalchimie\/)[^"]*)"/g)].flatMap(([, names, path]) => names.split(",").map((name) => `${path.startsWith(".") ? posix.join(dirname(file), path) : path.replace("@naturalchimie/common/", "common/src/")} ${name.trim().replace(/^type /, "").split(" as ")[0]}`)),
    );
    const exported = files.filter((file) => !ELSEWHERE.includes(file)).flatMap((file) => [...sources.get(file)!.matchAll(/^export (?:\/\*.*?\*\/\s*)?(?:async )?(?:const|let|function|type|interface|class) (\w+)/gm)].map(([, name]) => `${file} ${name}`));
    expect(files.filter((file) => /^export \{/m.test(sources.get(file)!))).toEqual([]);
    // The contract also names the parts of its own answers.
    expect(exported.filter((name) => !taken.includes(name) && !name.startsWith("common/src/contract.ts "))).toEqual([]);
  });
});

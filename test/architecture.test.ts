/** Rules the code must keep as it grows. They read the imports, never run them. See documentation/architecture.md. */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, posix } from "node:path";
import { describe, expect, it } from "vitest";

const listFiles = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = `${folder}/${entry.name}`;
    return entry.isDirectory() ? listFiles(path) : /\.tsx?$/.test(path) ? [path] : [];
  });
const files = ["source/common/src", "source/server/src", "source/client/src", "tools"].flatMap(listFiles);
const sources = new Map(files.map((file) => [file, readFileSync(file, "utf8")]));

/** Every import counts, type-only ones included: a type that travels both ways ties two modules just as much. */
const IMPORT = /(?:^|\n)\s*(?:import|export)\s(?:[^;"]*?\sfrom\s+)?"([^"]+)"|\bimport\("([^"]+)"\)/g;
const imports = new Map(
  files.map((file) => [
    file,
    [...sources.get(file)!.matchAll(IMPORT)].map((m) => m[1] ?? m[2]).map((path) => (path.startsWith(".") ? posix.join(dirname(file), path) : path.replace(/^@naturalchimie\/common\/(data\/)?/, (_, data) => `source/common/${data ?? "src/"}`))),
  ]),
);

type Layer = "engine" | "shared" | "server" | "client" | "tools";
const layerOf = (file: string): Layer => {
  const [root, , folder] = file.replace(/^source\//, "").split("/");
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
    expect(imports.get("source/server/src/wallet.ts")).toContain("source/server/src/counters.ts");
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
    expect(engine.flatMap((file) => imports.get(file)!.filter((path) => !path.startsWith("source/common/src/engine/")))).toEqual([]);
  });

  it("reads the time zone and the length of a day in one place", () => {
    const home = "source/server/src/calendar.ts";
    expect(files.filter((file) => file !== home && layerOf(file) === "server" && /Europe\/Paris|AT TIME ZONE|3_600_000|60 \* 60 \* 1000/.test(sources.get(file)!))).toEqual([]);
  });

  it("reads the environment in config.ts only", () => {
    expect(files.filter((file) => layerOf(file) !== "tools" && /process\.env/.test(sources.get(file)!))).toEqual(["source/server/src/config.ts"]);
  });

  it("asks who the player is on every route, those open to visitors aside", () => {
    const routes = files.filter((file) => layerOf(file) === "server" && file !== "source/server/src/routes.ts")
      .flatMap((file) => sources.get(file)!.split(/(?=\bapp\.(?:get|post|put|patch|delete)\()/).slice(1));
    expect(routes.length).toBeGreaterThan(100);
    const open = routes.filter((route) => !/\b(?:as(?:Player|Admin|Member)(?:<[^(]*>)?|requireUser)\(/.test(route)).map((route) => /"([^"]+)"/.exec(route)![1]);
    expect(open.sort()).toEqual(["/api/auth/callback", "/api/auth/events", "/api/auth/login", "/api/auth/logout", "/api/auth/register", "/api/auth/start", "/api/avatars/:frame/:face", "/api/players/:username"]);
  });

  it("logs through the server's log, or for a developer in the browser's console", () => {
    const logging = files.filter((file) => layerOf(file) !== "tools" && /\bconsole\.|\.log\.(?:info|warn|error|debug)\(/.test(sources.get(file)!));
    // moderator.ts is a command, which answers in the terminal.
    expect(logging.sort()).toEqual(["source/client/src/game/board.ts", "source/client/src/main.tsx", "source/server/src/app.ts", "source/server/src/main.ts", "source/server/src/moderator.ts", "source/server/src/signIn.ts"]);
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
      files.filter((file) => layerOf(file) !== "tools" && new RegExp(`(INSERT INTO|DELETE FROM|UPDATE) ${table}\\b`).test(sources.get(file)!)).filter((file) => !writers.some((name) => file === `source/server/src/${name}.ts`)).map((file) => `${file} writes ${table}`),
    );
    expect(wrong).toEqual([]);
  });

  it("talks to the outside through eternaltwin.ts only", () => {
    expect(files.filter((file) => layerOf(file) === "server" && /\bfetch\(|from "(?:node:https?|undici)"/.test(sources.get(file)!.replace(/^import type .*$/gm, "")))).toEqual(["source/server/src/eternaltwin.ts"]);
    expect(files.filter((file) => layerOf(file) === "server" && /translation\//.test(sources.get(file)!))).toEqual(["source/server/src/statistics.ts"]);
  });

  it("changes the player's balances in the wallet only", () => {
    const writers = files.filter((file) => /UPDATE players SET (?:\$\{|[^"`]*\b(?:gold|tokens|xp) = )/.test(sources.get(file)!));
    expect(writers.sort()).toEqual(["source/server/src/asPlayer.ts", "source/server/src/wallet.ts"]);
  });

  it("writes request schemas with routes.ts, which gives them their type", () => {
    const home = "source/server/src/routes.ts";
    expect(files.filter((file) => file !== home && layerOf(file) === "server" && /additionalProperties|type: "object"|\bBody: \{|\bParams: \{|\bQuerystring: \{/.test(sources.get(file)!))).toEqual([]);
  });

  it("answers with the types of contract.ts, never with shapes of the browser's own", () => {
    const answers = files.filter((file) => layerOf(file) === "client").flatMap((file) => [...sources.get(file)!.matchAll(/\b(?:api|useApi)<(\w+|\{)/g)].map(([, type]) => type));
    const described = sources.get("source/common/src/contract.ts")!;
    expect(answers.filter((type) => type !== "T" && !described.includes(`export type ${type} =`))).toEqual([]);
    const server = files.filter((file) => layerOf(file) === "server").map((file) => sources.get(file)!.replace(/^import .*$|\/\*[\s\S]*?\*\/|\/\/ .*$/gm, "")).join("\n");
    expect(answers.filter((type) => type !== "T" && !new RegExp(`\\b${type}\\b`).test(server))).toEqual([]);
  });

  it("installs in each module what it imports, and nothing else", () => {
    for (const module of ["common", "server", "client"]) {
      // What is only for development must not be installed in production.
      const packages = files.filter((file) => file.startsWith(`source/${module}/`) && !file.startsWith(`source/${module}/src/dev/`)).flatMap((file) => imports.get(file)!)
        .filter((path) => !/^node:|\.(?:ts|tsx|json|css)$/.test(path))
        .map((path) => path.split("/").slice(0, path.startsWith("@") ? 2 : 1).join("/"));
      const { dependencies = {} } = JSON.parse(readFileSync(`source/${module}/package.json`, "utf8"));
      expect(Object.keys(dependencies).filter((name) => name !== "@naturalchimie/common").sort(), module).toEqual([...new Set(packages)].sort());
    }
  });

  it("reaches what is for development only through an import a production build drops", () => {
    const isDev = (file: string) => /^source\/(?:client|server)\/src\/dev\//.test(file);
    const reaching = files.filter((file) => !isDev(file) && imports.get(file)!.some(isDev));
    expect(reaching.sort()).toEqual(["source/client/src/pages/Welcome.tsx", "source/server/src/app.ts"]);
    expect(sources.get("source/client/src/pages/Welcome.tsx")).toContain(`import.meta.env.MODE === "development" ? lazy(() => import("../dev/`);
    expect(sources.get("source/server/src/app.ts")).toContain(`if (config.passwords) (await import("./dev/`);
    for (const module of ["client", "server"]) expect(readFileSync(`source/${module}/Dockerfile.dockerignore`, "utf8").split(/\r?\n/)).toContain(`source/${module}/src/dev`);
  });

  it("names the type of every answer the browser reads", () => {
    expect(files.filter((file) => layerOf(file) === "client" && /[=?:(]\s*await api\(/.test(sources.get(file)!))).toEqual([]);
  });

  it("runs actions, shows errors and writes dates through the client's shared helpers", () => {
    const client = files.filter((file) => layerOf(file) === "client");
    const using = (pattern: RegExp, ...homes: string[]) => client.filter((file) => pattern.test(sources.get(file)!) && !homes.includes(file));
    expect(using(/className="error">\{/, "source/client/src/requests.tsx")).toEqual([]);
    expect(using(/\bsetBusy\(/, "source/client/src/requests.tsx")).toEqual([]);
    expect(using(/toLocale(?:Date|Time)?String\(|DateTimeFormat|NumberFormat/, "source/client/src/dates.ts", "source/client/src/i18n.tsx")).toEqual([]);
    expect(using(/`\/joueur\//, "source/client/src/community.tsx")).toEqual([]);
  });

  it("names the palette's colors by their variable", () => {
    const css = readFileSync("source/client/src/style.css", "utf8");
    const [palette] = /:root \{[^}]*\}/.exec(css)!;
    const colors = [...palette.matchAll(/--[\w-]+: (#\w+);/g)].map(([, color]) => color);
    expect(colors.length).toBeGreaterThan(5);
    expect(colors.filter((color) => new RegExp(`${color}\\b`, "i").test(css.replace(palette, "")))).toEqual([]);
  });

  it("writes each small rule once", () => {
    const homes: [RegExp, string][] = [
      [/\^Elt\\\(/, "source/server/src/items.ts"],
      [/\[randomInt\(\w+\.length\)\]/, "source/server/src/random.ts"],
      [/createHash\("sha256"\)\.update\(.*digest\("hex"\)/, "source/server/src/random.ts"],
      [/, -n\]/, "source/common/src/quantities.ts"],
      [/"(?:gucaul|kirvie|chouet)"/, "source/common/src/landmarks.ts"],
      [/SELECT \* FROM players WHERE user_id = \$1"|DELETE FROM conversations|SET face\[/, "source/server/src/player.ts"],
      [/UPDATE classes SET (?:gold|\w+_reputation|\$\{)/, "source/server/src/classes.ts"],
      [/Math\.max\(1, Math\.ceil/, "source/common/src/paging.ts"],
      [/SELECT id, username FROM users WHERE lower\(username\) = lower\(\$1\)"/, "source/server/src/player.ts"],
    ];
    expect(homes.flatMap(([pattern, home]) => files.filter((file) => file !== home && !file.startsWith("tools/") && pattern.test(sources.get(file)!)))).toEqual([]);
  });

  it("exports only what another module uses", () => {
    /** Reached by a dynamic import, or through `export *`. */
    const ELSEWHERE = ["source/server/src/main.ts", "source/server/src/dev/passwords.ts", "source/client/src/game/demo.ts", "source/client/src/game/curves.ts", "source/client/src/App.tsx"];
    const readers = [...sources, ...listFiles("test").map((file) => [file, readFileSync(file, "utf8")] as const)];
    const taken = readers.flatMap(([file, source]) =>
      [...source.matchAll(/import [^;"]*?\{([^}]*)\}[^;"]*?from "((?:\.|@naturalchimie\/)[^"]*)"/g)].flatMap(([, names, path]) => names.split(",").map((name) => `${path.startsWith(".") ? posix.join(dirname(file), path) : path.replace("@naturalchimie/common/", "source/common/src/")} ${name.trim().replace(/^type /, "").split(" as ")[0]}`)),
    );
    const exported = files.filter((file) => !ELSEWHERE.includes(file)).flatMap((file) => [...sources.get(file)!.matchAll(/^export (?:\/\*.*?\*\/\s*)?(?:async )?(?:const|let|function|type|interface|class) (\w+)/gm)].map(([, name]) => `${file} ${name}`));
    expect(files.filter((file) => /^export \{/m.test(sources.get(file)!))).toEqual([]);
    // The contract also names the parts of its own answers.
    expect(exported.filter((name) => !taken.includes(name) && !name.startsWith("source/common/src/contract.ts "))).toEqual([]);
  });
});

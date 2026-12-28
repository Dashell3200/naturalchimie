/**
 * Converts the XML files of the Motion Twin archive into validated JSON.
 * Usage: node tools/convert-data.ts <path to Naturalchimie2/data>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { XMLParser } from "fast-xml-parser";
import { convertRace } from "./convert-race.ts";
import { convertHelp, convertTitles } from "./convert-guide.ts";
import { convertStory } from "./convert-story.ts";

const source = process.argv[2];
if (!source) throw new Error("Indiquez le dossier Naturalchimie2/data de l'archive.");
/** Each module keeps the data that it alone uses. */
const MODULES: Record<string, string> = { elements: "common", objects: "common", places: "common", race: "common", help: "client" };
const pathOf = (name: string) => join(import.meta.dirname, "..", MODULES[name] ?? "server", "data", `${name}.json`);

type Node = Record<string, any>;
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
  textNodeName: "text",
  parseAttributeValue: false,
  parseTagValue: false,
  isArray: (name, _path, _isLeaf, isAttribute) => !isAttribute && ["element", "place", "move", "recipe", "disp", "o", "noway", "extraaction", "m", "obj"].includes(name),
});
const load = (file: string): Node => parser.parse(readFileSync(join(source, file), "utf8"));
const text = (node: unknown) =>
  String(typeof node === "object" && node ? ((node as Node).text ?? "") : (node ?? "")).trim();
const int = (value: string) => {
  const n = Number(value);
  if (!Number.isInteger(n)) throw new Error(`entier attendu : ${value}`);
  return n;
};
/** Removes the formatting tags of the original game, such as [g]gras[/g]. */
const plain = (node: unknown) => text(node).replace(/\[\/?[a-z]{1,2}\]/g, "").replace(/(éputation )\[([^\]]*)\]/g, "$1« $2 »").replace(/\[([^\]]*)\]/g, "$1").replace(/\s+/g, " ");
const check = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message);
};

const elements = load("elements.xml").elements.element.map((e: Node) => ({
  id: int(e.id),
  name: e.name,
  description: text(e),
  weight: int(e.weight),
  price: int(e.price),
  action: e.action ?? null,
}));
elements.forEach((e: Node, i: number) => check(e.id === i, `élément ${i} manquant`));

/** Path drawn on the map, in the walking direction, or null if it is not drawn. */
const road = (from: Node, move: Node): [number, number][] | null => {
  if (!move.road?.trim()) return null;
  const points = move.road.trim().split(",").map((point: string) => point.split(":").slice(0, 2).map(parseFloat)) as [number, number][];
  if (points.length < 2) return null; // paths of the archive that were never finished
  check(points.flat().every(Number.isFinite), `tracé illisible : ${from.id} vers ${move.to}`);
  const [x, y] = from.inf.split(":").map(Number);
  const distance = (p: [number, number]) => Math.hypot(p[0] - x, p[1] - y);
  return distance(points[0]) <= distance(points.at(-1)!) ? points : points.reverse();
};

const places = load("map.xml").map.place.map((p: Node) => {
  const chain = p.game.chain.split(";").map(int);
  check(chain.length === 4 && chain.every((id: number) => elements[id]), `chaîne invalide : ${p.id}`);
  return {
    id: p.id,
    name: p.name,
    region: int(p.region),
    school: p.align,
    description: plain(p.desc),
    position: p.inf.split(":").map(Number),
    // 1 or 2: the school cup and the Troc Trotteur can go through it.
    event: int(p.randevent ?? "0"),
    condition: text(p.pre) || null,
    // Reasons shown when the place is closed, in the order in which they must be tried.
    closed: (p.noway ?? []).map((n: Node) => ({ condition: n.cond ?? null, text: plain(n) || null, dialog: n.did ?? null })),
    cauldron: p.cauldron?.forced === "1",
    rest: (p.extraaction ?? []).filter((a: Node) => a.aid === "rest").map((a: Node) => a.cond)[0] ?? null,
    game: {
      mode: p.game.mode ?? "dft",
      // Corner of the scenery visible behind the play.
      view: (p.game.bg ?? "0:0").split(":").slice(0, 2).map(int),
      chain,
      artefacts: p.game.artft ?? "default",
      weightFactors: p.game.modWeight ?? null,
      belt: p.game.obj === "1",
      music: p.music ?? "gu1",
    },
    moves: (p.move ?? []).map((m: Node) => ({ to: m.to, road: road(p, m), cost: int(m.pa ?? "1"), condition: m.cond ?? null, visible: m.hidden ?? null })),
  };
});
const placeIds = new Set<string>(places.map((p: Node) => p.id));
check(placeIds.size === places.length, "lieu en double");
for (const p of places) for (const m of p.moves) check(placeIds.has(m.to), `chemin inconnu : ${p.id} vers ${m.to}`);

const regions = load("regions.xml").region.region.map((r: Node) => ({ id: int(r.iid), school: r.id, name: r.name }));

const objects = load("artefacts.xml").objects.o.flatMap((o: Node) => {
  const base = {
    id: o.id,
    name: o.name,
    description: plain(o.desc),
    flavor: plain(o.flavor),
    help: plain(o.gameHelp) || null,
    price: o.price ? int(o.price) : null,
    // Inventory.addObject ignores these items, which only exist in the puzzle.
    inventory: !/^(Neutral|Block|CountBlock|Joker|Sct)\b/.test(o.id),
    // Default values from src/data/Object.hx.
    cauldron: o.nocaul !== "1",
    playable: o.playable === "1",
    action: o.action ?? null,
  };
  if (o.id !== "Destroyer") return [base];
  // There is an empty crux for each element.
  return elements.map((e: Node) => ({
    ...base,
    id: `Destroyer(${e.id})`,
    name: base.name.trim() + " " + e.name,
    description: base.description.replace("::element::", e.name),
  }));
});
const objectIds = new Set<string>(objects.map((o: Node) => o.id));
check(objectIds.size === objects.length, "objet en double");

/** Three face recipes that Motion Twin had commented out, brought back into play in this remake. */
const UNRELEASED = ["bnose", "amouth", "bmouth"];
const recipesXml = readFileSync(join(source, "recipes.xml"), "utf8").replace(/<!--((?:(?!-->)[\s\S])*<recipe (?:(?!-->)[\s\S])*)-->/g, "$1");
const recipes = parser.parse(recipesXml).recipes.recipe.map((r: Node) => ({
  id: r.id,
  name: r.name,
  school: r.school ?? "gu",
  category: r.category,
  description: plain(r.desc),
  flavor: plain(r.flavor),
  forbidden: r.forbidden === "1",
  questOnly: r.quest === "1",
  flash: r.flash === "1",
  needs: text(r.needs).split(";").filter(Boolean).map((need) => {
    const i = need.lastIndexOf(":");
    return { item: need.slice(0, i), quantity: int(need.slice(i + 1)) };
  }),
  result: text(r.result),
  // « Extra Vexillum » was to be sold on the black market, never opened: it is found here at random, with the same weight.
  sources: (r.id === "ctoken" ? [{ way: "random", weight: "5" }] : r.disp ?? []).map((d: Node) => ({ way: d.way, weight: int(d.weight ?? "0"), condition: d.cond ?? null })),
}));
check(new Set(recipes.map((r: Node) => r.id)).size === recipes.length, "recette en double");
check(UNRELEASED.every((id) => recipes.some((r: Node) => r.id === id)), "recette mise de côté introuvable");
for (const r of recipes) {
  check(r.needs.length && r.result, `recette incomplète : ${r.id}`);
  for (const n of r.needs) {
    const element = /^Elt\((\d+)\)$/.exec(n.item);
    check(element ? elements[Number(element[1])] : objectIds.has(n.item), `ingrédient inconnu dans ${r.id} : ${n.item}`);
  }
}

const collections = load("collection.xml").collection.o.map((o: Node) => ({ id: o.id, name: o.name, description: plain(o) }));
const effects = load("effects.xml").effects.e;
const teleporters = effects
  .filter((e: Node) => /^tp(gu|ap|jz|gm|sk)$/.test(e.id))
  .map((e: Node) => ({ id: e.id, name: e.name, description: plain(e) }));

const recipeIds = new Set<string>(recipes.map((r: Node) => r.id));
const belongings = new Set([...collections, ...teleporters].map((c: Node) => c.id));
const merchants = load("merchants.xml").merchants.m.map((m: Node) => {
  const products = (m.obj ?? []).map((o: Node) => {
    const known = {
      art: objectIds.has(o.o) || /^Elt\(\d+\)$/.test(o.o),
      recipe: recipeIds.has(o.o),
      col: belongings.has(o.o),
      fx: belongings.has(o.o),
      special: true,
      troc: true,
    }[o.type as string];
    check(known, `article inconnu chez ${m.id} : ${o.type} ${o.o}`);
    const [tokens, gold] = o.cost.split(":").map(int);
    return {
      id: o.o,
      type: o.type,
      tokens,
      gold,
      quantity: int(o.qty ?? "1"),
      max: int(o.max ?? "1000"),
      // Number sold each day, or null if the article is always available.
      perDay: o.disp === "a" ? null : int(o.disp ?? "1"),
      condition: o.cond ?? null,
      visible: o.hideCond ?? null,
    };
  });
  if (m.place) check(placeIds.has(m.place), `boutique dans un lieu inconnu : ${m.id}`);
  return {
    id: m.id,
    name: m.fullName ?? m.name,
    intro: plain(m.intro).replaceAll("|", "").trim(),
    place: m.place || null,
    look: m.gfx,
    condition: m.cond ?? null,
    sell: { ratio: Number(m.sell?.ratio ?? "1"), products: m.sell?.products ?? "" },
    products,
  };
});

const { dailyTexts, seasons, people, quests, dialogs, keepers } = convertStory(source, {
  items: objectIds,
  places: placeIds,
  recipes: recipeIds,
  collections: new Set<string>(collections.map((c: Node) => c.id)),
  effects: new Set<string>(effects.map((e: Node) => e.id)),
});

/** The newspaper's « Le saviez-vous ? ». The adverts only had images, now lost. */
const zooms = load("guildian.xml").guildian.g.flatMap((g: Node) => {
  const element = /elt(\d+)\.png$/.exec(g.img)?.[1];
  return element ? [{ id: g.id, title: g.title, item: `Elt(${element})`, text: plain(g) }] : [];
});

writeFileSync(pathOf("help"), JSON.stringify(convertHelp(source), null, 1) + "\n");
const titles = convertTitles(source);

const race = convertRace({ load, plain, int, check, items: new Set([...objectIds, ...elements.map((e: Node) => `Elt(${e.id})`)]) });
writeFileSync(pathOf("race"), JSON.stringify(race, null, 1) + "\n");
console.log(`savoirs : ${race.knowledges.length}, récompenses : ${race.wheels.length}`);

for (const [name, rows] of Object.entries({ people, quests, dialogs, dailyTexts, seasons, elements, objects, places, regions, recipes, collections, teleporters, merchants, zooms, titles, keepers })) {
  writeFileSync(pathOf(name), JSON.stringify(rows, null, 1) + "\n");
  console.log(`${name} : ${rows.length}`);
}

/**
 * Convertit les fichiers XML de l'archive de Motion Twin en JSON vérifié.
 * Usage : node tools/convert-data.ts <chemin de Naturalchimie2/data>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { XMLParser } from "fast-xml-parser";

const source = process.argv[2];
if (!source) throw new Error("Indiquez le dossier Naturalchimie2/data de l'archive.");
const outDir = join(import.meta.dirname, "../src/data");

type Node = Record<string, any>;
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
  textNodeName: "text",
  parseAttributeValue: false,
  parseTagValue: false,
  isArray: (name) => ["element", "place", "move", "recipe", "disp", "o"].includes(name),
});
const load = (file: string): Node => parser.parse(readFileSync(join(source, file), "utf8"));
const text = (node: unknown) =>
  String(typeof node === "object" && node ? ((node as Node).text ?? "") : (node ?? "")).trim();
const int = (value: string) => {
  const n = Number(value);
  if (!Number.isInteger(n)) throw new Error(`entier attendu : ${value}`);
  return n;
};
/** Retire les balises de mise en forme du jeu d'origine, comme [g]gras[/g]. */
const plain = (node: unknown) => text(node).replace(/\[\/?\w+\]/g, "").replace(/\s+/g, " ");
const check = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message);
};

const elements = load("elements.xml").elements.element.map((e: Node) => ({
  id: int(e.id),
  name: e.name,
  description: text(e),
  weight: int(e.weight),
  price: int(e.price),
}));
elements.forEach((e: Node, i: number) => check(e.id === i, `élément ${i} manquant`));

const places = load("map.xml").map.place.map((p: Node) => {
  const chain = p.game.chain.split(";").map(int);
  check(chain.length === 4 && chain.every((id: number) => elements[id]), `chaîne invalide : ${p.id}`);
  return {
    id: p.id,
    name: p.name,
    region: int(p.region),
    school: p.align,
    description: text(p.desc),
    game: {
      mode: p.game.mode ?? "dft",
      chain,
      artefacts: p.game.artft ?? "default",
      weightFactors: p.game.modWeight ?? null,
      belt: p.game.obj === "1",
    },
    moves: (p.move ?? []).map((m: Node) => ({ to: m.to, cost: int(m.pa ?? "1"), condition: m.cond ?? null })),
  };
});
const placeIds = new Set(places.map((p: Node) => p.id));
check(placeIds.size === places.length, "lieu en double");
for (const p of places) for (const m of p.moves) check(placeIds.has(m.to), `chemin inconnu : ${p.id} vers ${m.to}`);

const objects = load("artefacts.xml").objects.o.flatMap((o: Node) => {
  const base = {
    id: o.id,
    name: o.name,
    description: plain(o.desc),
    flavor: plain(o.flavor),
    help: plain(o.gameHelp) || null,
    price: o.price ? int(o.price) : null,
    // Inventory.addObject ignore ces objets, qui n'existent que dans le puzzle.
    inventory: !/^(Neutral|Block|CountBlock|Joker|Sct)\b/.test(o.id),
    // Valeurs par défaut de src/data/Object.hx.
    cauldron: o.nocaul !== "1",
    playable: o.playable === "1",
    action: o.action ?? null,
  };
  if (o.id !== "Destroyer") return [base];
  // Il existe un crux à vide pour chaque élément.
  return elements.map((e: Node) => ({
    ...base,
    id: `Destroyer(${e.id})`,
    name: base.name.trim() + " " + e.name,
    description: base.description.replace("::element::", e.name),
  }));
});
const objectIds = new Set(objects.map((o: Node) => o.id));
check(objectIds.size === objects.length, "objet en double");

const recipes = load("recipes.xml").recipes.recipe.map((r: Node) => ({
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
  sources: (r.disp ?? []).map((d: Node) => ({ way: d.way, weight: int(d.weight ?? "0"), condition: d.cond ?? null })),
}));
check(new Set(recipes.map((r: Node) => r.id)).size === recipes.length, "recette en double");
for (const r of recipes) {
  check(r.needs.length && r.result, `recette incomplète : ${r.id}`);
  for (const n of r.needs) {
    const element = /^Elt\((\d+)\)$/.exec(n.item);
    check(element ? elements[Number(element[1])] : objectIds.has(n.item), `ingrédient inconnu dans ${r.id} : ${n.item}`);
  }
}

for (const [name, rows] of Object.entries({ elements, objects, places, recipes })) {
  writeFileSync(join(outDir, `${name}.json`), JSON.stringify(rows, null, 1) + "\n");
  console.log(`${name} : ${rows.length}`);
}

/** Lutte des classes : ingrédients demandés, arbre des savoirs et récompenses des rouages. */
type Node = Record<string, any>;
type Tools = {
  load: (file: string) => Node;
  plain: (node: unknown) => string;
  int: (value: string) => number;
  check: (ok: unknown, message: string) => void;
  items: Set<string>;
};
const SCHOOLS = ["ap", "jz", "gm", "sk"];
const list = (value: unknown): Node[] => (value === undefined ? [] : Array.isArray(value) ? value : [value]) as Node[];

export function convertRace({ load, plain, int, check, items }: Tools) {
  /** « 2 » pour toutes les écoles, « ap:8;gm:5 » quand la valeur dépend de l'école. */
  const needs: Record<string, Record<string, number>> = {};
  for (const o of [...load("elements.xml").elements.element.map((e: Node) => ({ id: `Elt(${e.id})`, need: e.need })), ...load("artefacts.xml").objects.o] as Node[]) {
    if (!o.need) continue;
    check(items.has(o.id), `ingrédient inconnu : ${o.id}`);
    needs[o.id] = Object.fromEntries(
      (o.need as string).split(";").flatMap((part) => {
        const [school, points] = part.includes(":") ? part.split(":") : [null, part];
        return (school ? [school] : SCHOOLS).map((s) => [s, int(points)]);
      }),
    );
  }

  const place = (k: Node) => k.place.split(",").map(int);
  const knowledges = list(load("knowledges.xml").knowledge.k).map((k) => {
    const values = k.values === undefined ? null : plain(k.values).split(",").map(int);
    const max = int(k.points);
    check(!values || values.length === max, `valeurs du savoir ${k.id}`);
    return {
      id: k.id as string,
      name: plain(k.name),
      description: plain(k.desc),
      place: place(k),
      max,
      school: (k.school as string) ?? null,
      /** Un seul de ces savoirs, au maximum, suffit. */
      after: k.pre ? (k.pre as string).split(",") : [],
      values,
      perMember: k.values?.pmv === "1",
      // Le prix de « Voie de la sagesse » baisse avec le niveau : « 2 rouages », puis « 1 rouage ».
      words: k.comp === undefined ? null : k.id === "exch" ? plain(k.comp).split("%").reverse() : plain(k.comp).split("%"),
    };
  });
  const ids = new Set(knowledges.map((k) => k.id));
  for (const k of knowledges) for (const id of k.after) check(ids.has(id), `savoir inconnu : ${id}`);

  const flag = (node: Node, name: string) => node[name] === "1";
  const wheels = list(load("sctRewards.xml").wheels.k).map((k) => {
    const found = ["token", "reput", "item", "otherrecipe", "randomrecipe", "secretrecipe"].flatMap((type) => list(k[type]).map((node) => ({ type, node })));
    check(found.length === 1, `récompense ${k.id}`);
    const { type, node } = found[0];
    const base = { all: flag(node, "all"), perMember: flag(node, "opm") };
    const reward = (() => {
      switch (type) {
        case "token": return { type, amount: int(node.v), ...base };
        case "reput": return { type, own: node.s === "mine", amount: int(node.v), ...base };
        case "item": {
          const [, item, quantity] = /^(.+):(\d+)$/.exec(node.v)!;
          check(items.has(item), `objet inconnu : ${item}`);
          return { type, item, amount: int(quantity), ...base };
        }
        case "otherrecipe": return { type, amount: int(node.v), ...base };
        case "randomrecipe": {
          const [maxWeight, minWeight] = node.v.split(":").map(int);
          return { type, minWeight, maxWeight, amount: 1, ...base };
        }
        default: {
          const [kind, quantity] = node.v.split(":");
          check(kind === "obj" || kind === "avatar", `recette secrète ${kind}`);
          return { type, kind, amount: int(quantity), ...base };
        }
      }
    })();
    const [step, line] = place(k);
    return { id: k.id as string, name: plain(k.name), summary: plain(k.list), line, step, reward };
  });
  return { needs, knowledges, wheels };
}

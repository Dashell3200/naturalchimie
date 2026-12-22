/** Convertit les quêtes, les dialogues et les personnages de l'archive, et vérifie tous leurs renvois. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { XMLParser } from "fast-xml-parser";

/** Noms connus des autres données, pour vérifier chaque renvoi. */
type Known = { items: Set<string>; places: Set<string>; recipes: Set<string>; collections: Set<string>; effects: Set<string> };
type Tag = { name: string; attributes: Record<string, string>; children: Tag[]; text: string };

const SCHOOLS = ["gu", "ap", "jz", "gm", "sk"];

/**
 * Dialogues laissés de côté. Ils servaient à la version d'essai ou aux tests, annonçaient un numéro offert du journal,
 * gratuit ici, ou doublent un bouton de la page.
 */
const UNUSED = new Set(["begin0-3", "callChx", "newsChx", "no_aparmy_reput", "testPnj", "keeper_buy", "keeper_cant_buy", "keeper_help"]);
/** Visites que le serveur d'origine déclenchait lui-même : elles attendent ici un souvenir du joueur, qu'elles effacent. */
const TRIGGERS: Record<string, string> = { newMsg: "newmsg", helpChx: "tired" };

/** Fins de dialogue où le joueur n'a pas fait ce qu'on attendait de lui : la quête n'avance pas. */
const FAILED_ENDINGS = new Set(["mitecd:nocock", "siflec:imp"]);
/** Corrections de fautes de l'archive : la condition d'origine regarde l'inventaire au lieu des objets de la quête. */
const CONDITION_FIXES: Record<string, string> = { "mitecd:nocock": "!hasqobject(Dalton:1)" };

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "", parseTagValue: false, preserveOrder: true, trimValues: false });

function readTags(file: string): Tag[] {
  const visit = (nodes: Record<string, any>[]): Tag[] =>
    nodes.flatMap((node) => {
      const name = Object.keys(node).find((k) => k !== ":@" && k !== "#text");
      if (!name || name.startsWith("?")) return [];
      const text = node[name].map((c: Record<string, any>) => c["#text"] ?? "").join("");
      return [{ name, attributes: node[":@"] ?? {}, children: visit(node[name]), text }];
    });
  return visit(parser.parse(readFileSync(file, "utf8")));
}

/** Retire les pauses, les expressions du personnage et les mises en valeur du texte d'origine. */
const clean = (source: string) =>
  source
    .replace(/%\w+%/g, "")
    .replaceAll('d"or', "d'or")
    .replace(/[|*]/g, " ")
    .replace(/[{}[\]]/g, "")
    .replace(/\s+/g, " ")
    .replace(/ ([.,])/g, "$1")
    .replace(/([?!]) (?=[?!])/g, "$1")
    .trim();

const quantities = (source: string | undefined, separator = ";"): Record<string, number> =>
  Object.fromEntries((source ?? "").split(separator).filter(Boolean).map((part) => {
    const [, item, quantity = "1"] = /^(\w+(?:\([^:]*\))?)(?::(\d+))?$/.exec(part) ?? [];
    if (!item) throw new Error(`objet invalide : ${part}`);
    return [item, Number(quantity)];
  }));

export function convertStory(source: string, known: Known) {
  const check = (ok: unknown, message: string) => {
    if (!ok) throw new Error(message);
  };
  const items = (value: string | undefined) => {
    const list = quantities(value);
    for (const id of Object.keys(list)) check(/^Elt\(\d+\)$/.test(id) || known.items.has(id), `objet inconnu : ${id}`);
    return Object.keys(list).length ? list : undefined;
  };
  const reference = (set: Set<string>, id: string | undefined) => {
    if (id) check(set.has(id), `renvoi inconnu : ${id}`);
    return id || undefined;
  };
  const place = (id: string | undefined) => reference(known.places, id);

  const people = readTags(join(source, "questPnjs.xml"))[0].children.map(({ attributes: a }) => ({ id: a.id, name: a.name, look: a.gid, place: place(a.zone)! }));
  const giver = new Map(people.map((p) => [p.id, p]));

  // --- Quêtes ---
  const play = (tag: Tag | undefined) => {
    if (!tag) return undefined;
    const { mode, artft, replace, replaceDefault, obj, fuo } = tag.attributes;
    check(!mode || mode === "Tutorial", `mode de quête inconnu : ${mode}`);
    const grid = tag.children.find((c) => c.name === "startGrid")?.attributes.g;
    return {
      pieces: artft || undefined,
      replaces: replace === "1" ? "all" : replaceDefault === "1" ? "default" : undefined,
      belt: obj === undefined ? undefined : obj === "1",
      lentBelt: fuo ? fuo.split(";") : undefined,
      grid: grid?.split(";").map((cell) => {
        const [, id, x, y] = /^(.+):(\d):(\d+)$/.exec(cell) ?? [];
        check(id, `case invalide : ${cell}`);
        return { x: Number(x), y: Number(y), cell: id };
      }),
    };
  };

  const goal = ({ name, attributes: a, children }: Tag) => {
    const base = { title: a.title ? clean(a.title) : undefined, step: a.step === "1" || undefined, secret: a.hidezone === "1" || undefined, place: place(a.zone) };
    const modified = play(children.find((c) => c.name === "playMod"));
    switch (name) {
      case "talk": return { type: "talk", ...base, dialog: a.did };
      case "collect": return { type: "collect", ...base, items: items(a.o), play: modified };
      case "create": return { type: "create", ...base, items: items(a.o), together: a.allInOne === "1" || undefined, play: modified };
      case "chain": return { type: "chain", ...base, index: Number(a.index), play: modified };
      case "score": return { type: "score", ...base, ratio: Number(a.ratio), play: modified };
      case "cauldron": return { type: "cauldron", ...base, recipe: reference(known.recipes, a.r), times: Number(a.qty ?? 1), lent: a.add === "1" || undefined, collect: a.collect === "1" || undefined };
      case "use": return {
        type: "use", ...base, items: items(a.o), questItems: items(a.qo), gold: Number(a.gold ?? 0) || undefined, questGive: items(a.qgive),
        action: clean(a.action), text: clean(a.text),
      };
      case "msg": return { type: "message", ...base, action: clean(a.action), text: clean(a.text), auto: a.auto === "1" || undefined };
      case "fx": case "nofx": return { type: "effect", ...base, effect: reference(known.effects, a.fid), present: name === "fx" };
    }
  };
  const reward = ({ name, attributes: a }: Tag) => {
    switch (name) {
      case "xp": case "gold": return { type: name, amount: Number(a.v) };
      case "reput": check(SCHOOLS.includes(a.s), `école inconnue : ${a.s}`); return { type: "reputation", school: a.s, amount: Number(a.v) };
      case "item": return { type: "items", items: items(a.v) };
      case "recipe": return { type: "recipe", recipe: reference(known.recipes, a.v) };
      case "randomrecipe": { const [max, min] = a.v.split(":").map(Number); return { type: "randomRecipe", minWeight: min, maxWeight: max }; }
      case "slot": return { type: "pocket" };
    }
  };

  const quests = readdirSync(join(source, "quests")).filter((f) => f.endsWith(".xml")).sort().flatMap((file) =>
    readTags(join(source, "quests", file))[0].children.map((q) => {
      const { attributes: a } = q;
      const begin = q.children.find((c) => c.name === "begin");
      const end = q.children.find((c) => c.name === "end");
      const parts = q.children.filter((c) => c !== begin && c !== end).map((c) => ({ tag: c, goal: goal(c), reward: reward(c) }));
      for (const p of parts) check(p.goal || p.reward, `élément de quête inconnu : ${a.id} ${p.tag.name}`);
      check(giver.has(a.from), `personnage inconnu : ${a.from}`);
      const quest = {
        id: a.id,
        name: clean(a.name),
        from: a.from,
        condition: a.cond ?? null,
        visible: a.hideCond ?? null,
        school: a.race ?? null,
        daily: a.repeat === "1",
        generated: a.rand === "1",
        locked: a.protect === "1",
        begin: { text: clean(begin?.text ?? ""), give: items(begin?.attributes.qgive), noEffect: reference(known.effects, begin?.attributes.noeffect) },
        end: { text: clean(end?.text ?? ""), place: place(end?.attributes.zone), auto: end?.attributes.auto === "1" || undefined },
        goals: parts.flatMap((p) => p.goal ?? []),
        rewards: parts.flatMap((p) => p.reward ?? []),
      };
      check(quest.generated || (quest.goals.length && quest.rewards.length && quest.begin.text && quest.end.text && quest.name), `quête incomplète : ${a.id}`);
      return quest;
    }),
  );
  check(new Set(quests.map((q) => q.id)).size === quests.length, "quête en double");

  // --- Dialogues ---
  const link = (url: string | undefined): string | undefined => {
    if (!url || ["/act", "/user/subscribe"].includes(url)) return undefined;
    const known: Record<string, string> = { "/act/play": "play", "/act/quest/info": "quest", "/user/account": "profile", "/user/quitSchool": "leave", "/act/xmasGift": "photo", "/act/xmasPicts": "album", "/gf/wheel": "wheel", "/gf/friends": "sponsored", "/gf/infos": "sponsored", "/msg": "messages", "/act/htp": "recall", "/act/do?a=helpChx": "tonic" };
    const cut = /^\/act\/do\?a=hair&c=(\d)$/.exec(url.replace("&amp;", "&"));
    if (cut) return `hair:${cut[1]}`;
    if (known[url]) return known[url];
    const [, action, argument] = /^\/(act\?did|act\/gosub\?to|act\/discover\?to|user\/subSchool\?s)=(\w+)$/.exec(url) ?? [];
    check(action, `adresse inconnue : ${url}`);
    return `${{ "act?did": "dialog", "act/gosub?to": "enrol", "act/discover?to": "dialog:po", "user/subSchool?s": "join" }[action]}${action.startsWith("act/discover") ? "" : ":"}${argument}`;
  };
  const DIALOG_ATTRIBUTES = new Set([
    "id", "next", "off", "frame", "fast", "quest", "url", "urlauto", "give", "take", "dtake", "qgive", "qtake", "effect", "noeffect", "collection", "nocollection", "recipe", "gold", "dreput",
  ]);
  const dialogs = ["dialogs", "dialogs/quest", "dialogs/cauldron"].flatMap((folder) =>
    readdirSync(join(source, folder)).filter((f) => f.endsWith(".xml") && !UNUSED.has(f.slice(0, -4))).sort().map((file) => {
      const id = file.slice(0, -4);
      const [root] = readTags(join(source, folder, file));
      const { attributes: d } = root;
      const phaseTags = root.children.filter((c) => c.name === "phase");
      const linkTags = root.children.filter((c) => c.name === "a");
      const phaseIds = new Set(phaseTags.map((p) => p.attributes.id));
      const linkIds = new Set(linkTags.map((a) => a.attributes.id));
      check(phaseIds.has("begin") && phaseIds.size === phaseTags.length && linkIds.size === linkTags.length, `dialogue invalide : ${id}`);

      const trigger = TRIGGERS[id];
      const phases = Object.fromEntries(phaseTags.map(({ attributes: p, text }) => {
        for (const name of Object.keys(p)) check(DIALOG_ATTRIBUTES.has(name), `effet inconnu : ${id} ${name}`);
        const next = (p.next ?? "").split(":").filter(Boolean);
        for (const n of next) check(phaseIds.has(n) || linkIds.has(n), `suite inconnue : ${id} ${n}`);
        if (p.quest) check(giver.has(p.quest), `quêtes inconnues : ${id} ${p.quest}`);
        const [school, points] = p.dreput?.split(":") ?? [];
        const taken = { ...items(p.take), ...items(p.dtake) };
        return [p.id, {
          text: clean(text),
          narration: p.off !== undefined || p.frame === "hide" || undefined,
          frame: p.frame === "hide" ? undefined : p.frame,
          next: next.length ? next : undefined,
          failed: FAILED_ENDINGS.has(`${id}:${p.id}`) || undefined,
          quests: p.quest,
          go: link(p.url ?? p.urlauto),
          give: items(p.give),
          take: Object.keys(taken).length ? taken : undefined,
          questGive: items(p.qgive),
          questTake: items(p.qtake),
          effects: p.effect?.split(":").map((e) => reference(known.effects, e)!),
          noEffects: trigger && p.id === "begin" ? [trigger] : p.noeffect?.split(":").map((e) => reference(known.effects, e)!),
          collection: reference(known.collections, p.collection),
          noCollection: reference(known.collections, p.nocollection),
          recipe: reference(known.recipes, p.recipe),
          gold: p.gold ? Number(p.gold) : undefined,
          reputation: school ? { school, amount: Number(points) } : undefined,
        }];
      }));
      const links = Object.fromEntries(linkTags.map(({ attributes: a, text }) => {
        const target = a.target ?? a.id;
        const go = link(a.url ?? a.urlauto);
        check(phaseIds.has(target) || go || ["exit", "end"].includes(a.id), `réponse sans suite : ${id} ${a.id}`);
        return [a.id, { text: clean(text), condition: CONDITION_FIXES[`${id}:${a.id}`] ?? a.cond, to: phaseIds.has(target) ? target : undefined, go }];
      }));
      return {
        id,
        place: place(d.place) ?? null,
        name: clean(d.name),
        // Katarina n'a de dessin que sur la page de la roue.
        look: d.gfx || (id === "wheel" ? "kat" : ""),
        kind: folder === "dialogs/quest" ? "quest" : folder === "dialogs/cauldron" ? "cauldron" : "open",
        condition: trigger ? `fx(${trigger})` : d.cond ?? null,
        auto: d.auto === "1" || trigger !== undefined,
        phases,
        links,
      };
    }),
  );
  const dialogIds = new Set(dialogs.map((d) => d.id));
  check(dialogIds.size === dialogs.length, "dialogue en double");
  for (const q of quests) for (const g of q.goals) if (g.type === "talk") check("dialog" in g && dialogIds.has(g.dialog!), `dialogue de quête inconnu : ${q.id}`);
  for (const d of dialogs) for (const p of [...Object.values(d.phases), ...Object.values(d.links)]) {
    if (p.go?.startsWith("dialog:")) check(dialogIds.has(p.go.slice(7)), `dialogue inconnu : ${p.go}`);
  }

  // --- Quêtes tirées au sort ---
  const texts = new Map(readTags(join(source, "texts.xml"))[0].children.map((t) => [t.attributes.id, t.text]));
  const dailyTexts = Array.from({ length: 8 }, (_, type) => {
    const list = [];
    for (let n = 0; texts.has(`gen_quest_${type}_name_${n}`); n++) {
      const [name, begin, title, end] = ["name", "begin", "title", "end"].map((part) => clean(texts.get(`gen_quest_${type}_${part}_${n}`)!));
      list.push({ name, begin, title, end });
    }
    check(list.length, `textes manquants pour les quêtes de type ${type}`);
    return list;
  });

  const seasons = readTags(join(source, "worldMod.xml"))[0].children.map((mod) => ({
    id: mod.attributes.id,
    name: mod.attributes.name,
    mods: mod.children.map((m) => ({ school: m.attributes.align ?? null, place: m.attributes.zone || null, play: play(m)! })),
  }));
  // --- Gardiens des chaudrons : ce qu'ils disent d'une recette ---
  const keepers = readTags(join(source, "keepers.xml"))[0].children.map(({ attributes, children }) => {
    const remarks = (name: string) =>
      children.filter((c) => c.name === name).map((c) => ({
        text: clean(c.text),
        frame: c.attributes.frame.replace("anry", "angry"),
        ...(c.attributes.to && { effect: c.attributes.to }),
        ...(c.attributes.cat && { category: c.attributes.cat }),
      }));
    const [forbidden, fail, luck] = ["forbidden", "fail", "luck"].map((name) => remarks(name)[0]);
    check(forbidden && fail && luck, `répliques manquantes pour le gardien ${attributes.id}`);
    return { id: attributes.id, look: attributes.gfx, forbidden, fail, luck, goOut: remarks("goOut"), success: remarks("success") };
  });
  return { people, quests, dialogs, dailyTexts, seasons, keepers };
}

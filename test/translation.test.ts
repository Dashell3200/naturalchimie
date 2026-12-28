import help from "../source/client/data/help.json" with { type: "json" };
import elements from "@naturalchimie/common/data/elements.json" with { type: "json" };
import objects from "@naturalchimie/common/data/objects.json" with { type: "json" };
import { ARTICLE_RUBRICS, REFUSALS } from "@naturalchimie/common/community.ts";
import {
  categoryName, counterName, gradeName, itemName, knowledgeName, ofSchool, placeName, rankName, refusalName, regionName, reputationName, rewardName, rubricName, schoolName, shopName,
  titleName,
} from "@naturalchimie/common/names.ts";
import { HIGHEST_RANK, LOWEST_RANK, SCHOOLS } from "@naturalchimie/common/schools.ts";
import { say } from "@naturalchimie/common/text.ts";
import dailyVariants from "../source/server/data/dailyVariants.json" with { type: "json" };
import titles from "../source/server/data/titles.json" with { type: "json" };
import zooms from "../source/server/data/zooms.json" with { type: "json" };
import { belongings } from "../source/server/src/models/player/belongings.ts";
import { dialogs } from "../source/server/src/models/quests/dialogData.ts";
import { keepers } from "../source/server/src/models/world/keeper.ts";
import { merchants } from "../source/server/src/models/world/merchants.ts";
import { places } from "../source/server/src/models/world/places.ts";
import { MAX_GRADE } from "../source/server/src/models/player/progress.ts";
import { quests } from "../source/server/src/models/quests/questSteps.ts";
import { describeKnowledge, knowledges, rewardSummary, wheelRewards } from "../source/server/src/models/classes/raceRules.ts";
import { RECIPE_CATEGORIES } from "../source/server/src/models/player/ranks.ts";
import { recipes } from "../source/server/src/models/world/recipes.ts";
import { globSync, readdirSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { TYPE, parse, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { describe, expect, it } from "vitest";
import { chooseLanguage, LANGUAGES } from "../source/client/src/core/language.ts";

const REFERENCE = "fr";
const domains = readdirSync(`source/client/translation/${REFERENCE}`).sort();
/** The stories of the original game, 500 KB in all. A language without one of these files shows it in French. */
const STORIES = ["daily.json", "dialogs.json", "help.json", "items.json", "places.json", "quests.json", "recipes.json"];
const read = (code: string, file: string): Record<string, string> => JSON.parse(readFileSync(`source/client/translation/${code}/${file}`, "utf8"));

type Shape = { names: Set<string>; plurals: { name: string; cases: string[] }[]; selects: Set<string> };
/** Arguments and tags of a message, wherever they are, and the cases of its plurals and choices. */
function shapeOf(elements: MessageFormatElement[], shape: Shape = { names: new Set(), plurals: [], selects: new Set() }): Shape {
  for (const element of elements) {
    if (element.type === TYPE.literal || element.type === TYPE.pound) continue;
    shape.names.add(element.type === TYPE.tag ? `<${element.value}>` : element.value);
    if (element.type === TYPE.tag) shapeOf(element.children, shape);
    if (element.type === TYPE.plural || element.type === TYPE.select) {
      if (element.type === TYPE.plural && element.pluralType === "cardinal") shape.plurals.push({ name: element.value, cases: Object.keys(element.options) });
      if (element.type === TYPE.select) shape.selects.add(`${element.value}: ${Object.keys(element.options).sort()}`);
      for (const { value } of Object.values(element.options)) shapeOf(value, shape);
    }
  }
  return shape;
}

describe("translations", () => {
  it("has one folder for each language offered", () => {
    expect(readdirSync("source/client/translation").sort()).toEqual(LANGUAGES.map(({ code }) => code).sort());
  });

  it.each(LANGUAGES)("says everything in $name, with the same arguments", ({ code, locale }) => {
    const translated = readdirSync(`source/client/translation/${code}`).sort();
    expect([...new Set([...translated, ...STORIES])].sort()).toEqual(domains);
    // Millions and fractions have their own case in some languages: `other` serves them.
    const needed = new Intl.PluralRules(locale).resolvedOptions().pluralCategories.filter((category) => category !== "many" || ["ar", "ru"].includes(code));
    const wrong: string[] = [];
    for (const file of translated) {
      const reference = read(REFERENCE, file);
      const texts = read(code, file);
      expect(Object.keys(texts).sort(), `${code}/${file}`).toEqual(Object.keys(reference).sort());
      for (const [key, text] of Object.entries(texts)) {
        const [mine, theirs] = [shapeOf(parse(text)), shapeOf(parse(reference[key]))];
        const id = `${basename(file, ".json")}.${key}`;
        const same = (a: Set<string>, b: Set<string>) => String([...a].sort()) === String([...b].sort());
        if (!text.trim() || !same(mine.names, theirs.names) || !same(mine.selects, theirs.selects)) wrong.push(`${id}: ${text}`);
        // The reference keeps the original game's wording, which has labels always in the plural.
        if (code !== REFERENCE) for (const { name, cases } of mine.plurals) if (!needed.every((category) => cases.includes(category))) wrong.push(`${id}: {${name}} lacks one of ${needed}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  const sourcesOf = (files: string) => globSync(files).map((file) =>
    [file.replaceAll("\\", "/"), readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, "")] as const);

  const client = sourcesOf("source/client/src/**/*.{ts,tsx}");
  const server = sourcesOf("source/{server,common}/src/**/*.ts");

  /** What follows `start`, up to the end of the call or element it is in. */
  const restOfCall = (source: string, start: number) => {
    let depth = 0;
    for (let i = start; i < source.length; i++) {
      if ("({[".includes(source[i])) depth++;
      else if (")}]".includes(source[i]) && --depth < 0) return source.slice(start, i);
      else if (depth === 0 && source.startsWith("/>", i)) return source.slice(start, i);
    }
    return source.slice(start);
  };

  it("receives every argument where it is shown", () => {
    const missing: string[] = [];
    let calls = 0;
    for (const [file, source] of [...client, ...server]) {
      for (const match of source.matchAll(/(?:\bt\(|\bsay\(|<T\s+id=)"(\w+)\.([^"]+)"/g)) {
        calls++;
        const [start, domain, key] = match;
        const call = restOfCall(source, match.index + start.length);
        // Values made by a function of the same file are looked for in the whole file.
        const given = /values=\{\w+\(|\.\.\.\w+\(/.test(call) ? source : call;
        for (const name of shapeOf(parse(read(REFERENCE, `${domain}.json`)[key])).names) {
          const plain = name.replace(/[<>]/g, "");
          if (name !== "<b>" && name !== "<i>" && !new RegExp(`\\b${plain}\\s*[:,}(]`).test(given)) missing.push(`${file}: ${domain}.${key} lacks ${name}`);
        }
      }
    }
    expect(calls).toBeGreaterThan(700);
    expect(missing).toEqual([]);
  });

  it("uses every text", () => {
    const sources = [...client, ...server].map(([, source]) => source).join("\n");
    /** Some ids end with a value, like `classes.right.${right}`: their beginning is enough. */
    const families = [...sources.matchAll(/`(\w+\.[\w.]*)\$\{/g)].map(([, start]) => start);
    const unused = domains.flatMap((file) => Object.keys(read(REFERENCE, file)).map((key) => `${basename(file, ".json")}.${key}`))
      .filter((id) => !sources.includes(`"${id}"`) && !families.some((start) => id.startsWith(start)));
    expect(unused).toEqual([]);
  });

  it("gives each thing of the game its texts, and keeps none for what is gone", () => {
    /** Every key found in what the server shows, however deep. */
    const keysIn = (value: unknown): string[] =>
      typeof value !== "object" || value === null || value instanceof Map ? []
      : "say" in value ? [value.say as string, ...keysIn((value as { with?: object }).with)]
      : Object.values(value).flatMap(keysIn);
    const items = [...elements.map(({ id }) => `Elt(${id})`), ...objects.map(({ id }) => id)];
    const shown = new Set([
      ...keysIn([
        quests.filter((q) => !q.generated).map(({ name, begin, end, goals }) => [name, begin.text, end.text, goals.map((g) => [g.title, "action" in g && g.action, "text" in g && g.text])]),
        quests.filter((q) => q.named).map((q) => q.name),
        recipes, belongings, keepers,
        dialogs.map((d) => [
          d.name, d.person,
          Object.entries(d.phases).map(([phase, { silent }]) => !silent && say(`dialogs.${d.id}.${phase}`)),
          Object.keys(d.links).map((link) => say(`dialogs.${d.id}.answer.${link}`)),
        ]),
        knowledges.map((k) => [knowledgeName(k.id), describeKnowledge(k, 1, 5)]), wheelRewards.map((r) => [rewardName(r.id), rewardSummary(r.id)]),
        items.map((id) => [itemName(id), say(`items.${id}.description`)]),
        places.map((p) => [placeName(p.id), !p.bare && say(`places.${p.id}.description`), p.closed.map((c, i) => c.text && say(`places.${p.id}.closed.${i}`))]),
        merchants.map((m) => [shopName(m.id), say(`shops.${m.id}`)]),
        titles.map((t) => [counterName(t.id), t.titles.map((at) => titleName(`${t.id}:${at}`))]),
        zooms.map((z) => [say(`zooms.${z.id}.title`), say(`zooms.${z.id}.text`)]),
        dailyVariants.map((n, type) => Array.from({ length: n }, (_, i) => ["name", "begin", "title", "end"].map((part) => say(`daily.${type}.${i}.${part}`)))),
        help.menu.map((_, i) => say(`help.menu.${i}`)),
        help.sections.map((s) => [say(`help.${s.id}.title`), s.blocks.map((b, i) => [say(`help.${s.id}.${i}.title`), say(`help.${s.id}.${i}.text`), "tip" in b && b.tip && say(`help.${s.id}.${i}.tip`)])]),
        SCHOOLS.map((id, i) => [schoolName(id), ofSchool(id), regionName(i)]),
        RECIPE_CATEGORIES.map(categoryName),
        Array.from({ length: HIGHEST_RANK - LOWEST_RANK + 1 }, (_, i) => reputationName(i + LOWEST_RANK)),
        Array.from({ length: MAX_GRADE + 1 }, (_, i) => gradeName(i)),
        Array.from({ length: 6 }, (_, i) => rankName(i)),
        Array.from({ length: ARTICLE_RUBRICS }, (_, i) => rubricName(i)),
        Array.from({ length: REFUSALS }, (_, i) => refusalName(i)),
      ]),
    ]);
    const written = domains.flatMap((file) => Object.keys(read(REFERENCE, file)).map((key) => `${basename(file, ".json")}.${key}`));
    expect([...shown].filter((key) => !written.includes(key))).toEqual([]);
    const sources = [...client, ...server].map(([, source]) => source).join("\n");
    /** Items have a help or not: the browser looks. */
    const free = /^items\..*\.help$|^daily\.position\.|^names\.person\./;
    const world = /^(?:names|belongings|daily|dialogs|help|items|keepers|places|quests|race|recipes|shops|zooms)\./;
    expect(written.filter((key) => world.test(key) && !shown.has(key) && !free.test(key) && !sources.includes(`"${key}"`))).toEqual([]);
  });

  it("leaves no French in the server", () => {
    const left = server.flatMap(([file, source]) =>
      source.split("\n").filter((line) => /["`][^"`]*(?:[àâçéèêëîïôùûœÉÈÊ«]|\b(?:vous|votre|vos|une|les|des|est|pour|avec|pas)\b)/.test(line) && !/À-ÖØ/.test(line)).map((line) => `${file}: ${line.trim()}`));
    expect(left).toEqual([]);
  });

  it("leaves no French in the client", () => {
    /** Names of languages, and the front page's address, /journal/une. */
    const NAMES = /Français|Español|"une"|\/une\b/g;
    const left = client.flatMap(([file, source]) =>
      source.split("\n")
        .filter((line) => /[àâçéèêëîïôùûœÀÉÈÊ]|\b(?:vous|votre|vos|une|les|des|est|pour|avec)\b/.test(line.replace(NAMES, "")) && !/^import /.test(line))
        .map((line) => `${file}: ${line.trim()}`));
    expect(left).toEqual([]);
  });
});

it("follows the player's choice, then the browser, then English", () => {
  expect(chooseLanguage("ja", ["fr-FR"]).code).toBe("ja");
  expect(chooseLanguage(null, ["pt-BR", "zh-Hans-CN", "fr"]).code).toBe("zh");
  expect(chooseLanguage("klingon", ["pt"]).code).toBe("en");
});

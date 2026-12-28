import { globSync, readdirSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { TYPE, parse, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { describe, expect, it } from "vitest";
import { chooseLanguage, LANGUAGES } from "../client/src/language.ts";

const REFERENCE = "fr";
const domains = readdirSync(`client/translation/${REFERENCE}`).sort();
const read = (code: string, file: string): Record<string, string> => JSON.parse(readFileSync(`client/translation/${code}/${file}`, "utf8"));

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
    expect(readdirSync("client/translation").sort()).toEqual(LANGUAGES.map(({ code }) => code).sort());
  });

  it.each(LANGUAGES)("says everything in $name, with the same arguments", ({ code, locale }) => {
    expect(readdirSync(`client/translation/${code}`).sort()).toEqual(domains);
    // Millions and fractions have their own case in some languages: `other` serves them.
    const needed = new Intl.PluralRules(locale).resolvedOptions().pluralCategories.filter((category) => category !== "many" || ["ar", "ru"].includes(code));
    const wrong: string[] = [];
    for (const file of domains) {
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

  const client = globSync("client/src/**/*.{ts,tsx}").map((file) =>
    [file.replaceAll("\\", "/"), readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, "")] as const);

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
    for (const [file, source] of client) {
      for (const match of source.matchAll(/(?:\bt\(|<T\s+id=)"(\w+)\.([^"]+)"/g)) {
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
    expect(calls).toBeGreaterThan(500);
    expect(missing).toEqual([]);
  });

  it("uses every text", () => {
    const sources = client.map(([, source]) => source).join("\n");
    /** Some ids end with a value, like `classes.right.${right}`: their beginning is enough. */
    const families = [...sources.matchAll(/`(\w+\.[\w.]*)\$\{/g)].map(([, start]) => start);
    const unused = domains.flatMap((file) => Object.keys(read(REFERENCE, file)).map((key) => `${basename(file, ".json")}.${key}`))
      .filter((id) => !sources.includes(`"${id}"`) && !families.some((start) => id.startsWith(start)));
    expect(unused).toEqual([]);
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

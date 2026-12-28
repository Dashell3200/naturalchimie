import { globSync, readdirSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { TYPE, parse, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { describe, expect, it } from "vitest";
import { chooseLanguage, LANGUAGES } from "../src/client/language.ts";

const REFERENCE = "fr";
const domains = readdirSync(`src/translation/${REFERENCE}`).sort();
const read = (code: string, file: string): Record<string, string> => JSON.parse(readFileSync(`src/translation/${code}/${file}`, "utf8"));

type Shape = { names: Set<string>; plurals: { name: string; cases: string[] }[] };
/** Arguments and tags of a message, wherever they are, and the cases of its plurals. */
function shapeOf(elements: MessageFormatElement[], shape: Shape = { names: new Set(), plurals: [] }): Shape {
  for (const element of elements) {
    if (element.type === TYPE.literal || element.type === TYPE.pound) continue;
    shape.names.add(element.type === TYPE.tag ? `<${element.value}>` : element.value);
    if (element.type === TYPE.tag) shapeOf(element.children, shape);
    if (element.type === TYPE.plural || element.type === TYPE.select) {
      if (element.type === TYPE.plural && element.pluralType === "cardinal") shape.plurals.push({ name: element.value, cases: Object.keys(element.options) });
      for (const { value } of Object.values(element.options)) shapeOf(value, shape);
    }
  }
  return shape;
}

describe("translations", () => {
  it("has one folder for each language offered", () => {
    expect(readdirSync("src/translation").sort()).toEqual(LANGUAGES.map(({ code }) => code).sort());
  });

  it.each(LANGUAGES.filter(({ code }) => code !== REFERENCE))("says everything in $name, with the same arguments", ({ code, locale }) => {
    expect(readdirSync(`src/translation/${code}`).sort()).toEqual(domains);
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
        if (!text.trim() || String([...mine.names].sort()) !== String([...theirs.names].sort())) wrong.push(`${id}: ${text}`);
        for (const { name, cases } of mine.plurals) if (!needed.every((category) => cases.includes(category))) wrong.push(`${id}: {${name}} lacks one of ${needed}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  const client = globSync("src/client/**/*.{ts,tsx}").map((file) => [file.replaceAll("\\", "/"), readFileSync(file, "utf8")] as const);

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
      source.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, "").split("\n")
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

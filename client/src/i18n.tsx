/** Texts of the interface, in ICU MessageFormat, from client/translation/<language>/<domain>.json. */
import { IntlMessageFormat } from "intl-messageformat";
import { Fragment, createElement, type ReactNode } from "react";
import type account from "../translation/fr/account.json" with { type: "json" };
import type classes from "../translation/fr/classes.json" with { type: "json" };
import type common from "../translation/fr/common.json" with { type: "json" };
import type community from "../translation/fr/community.json" with { type: "json" };
import type game from "../translation/fr/game.json" with { type: "json" };
import type player from "../translation/fr/player.json" with { type: "json" };
import type staff from "../translation/fr/staff.json" with { type: "json" };
import type world from "../translation/fr/world.json" with { type: "json" };
import { language } from "./language.ts";

/** French is the reference: test/translation.test.ts compares the other languages with it. */
type Domains = {
  account: typeof account; classes: typeof classes; common: typeof common; community: typeof community;
  game: typeof game; player: typeof player; staff: typeof staff; world: typeof world;
};
/** Like "world.leave". */
export type TextId = { [D in keyof Domains]: `${D}.${keyof Domains[D] & string}` }[keyof Domains];

const files = import.meta.glob<Record<string, string>>("../translation/*/*.json", { import: "default" });
const texts = new Map<string, string>();
const formats = new Map<string, IntlMessageFormat>();

/** To await before any module that shows text is loaded. */
export async function loadTexts(code: string = language.code) {
  await Promise.all(
    Object.entries(files).map(async ([path, load]) => {
      const [folder, file] = path.split("/").slice(-2);
      if (folder !== code) return;
      for (const [key, text] of Object.entries(await load())) texts.set(`${file.replace(".json", "")}.${key}`, text);
    }),
  );
}

function formatOf(id: TextId): IntlMessageFormat {
  let format = formats.get(id);
  if (!format) {
    const text = texts.get(id);
    if (text === undefined) throw new Error(`missing text: ${id}`);
    format = new IntlMessageFormat(text, language.locale);
    formats.set(id, format);
  }
  return format;
}

/** A text without markup, for attributes, dialogs and drawings. */
export const t = (id: TextId, values?: Record<string, string | number>) => formatOf(id).format(values) as string;

type Tag = (inside: ReactNode) => ReactNode;
const together = (parts: unknown) => createElement(Fragment, null, ...(Array.isArray(parts) ? parts : [parts]) as ReactNode[]);
const TAGS: Record<string, Tag> = { b: (inside) => <strong>{inside}</strong>, i: (inside) => <em>{inside}</em> };

/** A text with elements in it: `<b>` and `<i>` always work, `values` gives the others, like `link: (inside) => <a>{inside}</a>`. */
export function T({ id, values = {} }: { id: TextId; values?: Record<string, ReactNode | Tag> }) {
  const all = Object.entries({ ...TAGS, ...values }).map(([name, value]) => [name, typeof value === "function" ? (parts: unknown) => value(together(parts)) : value]);
  return together(formatOf(id).format(Object.fromEntries(all)));
}

const numbers = new Intl.NumberFormat(language.locale);
export const formatNumber = (n: number) => numbers.format(n);

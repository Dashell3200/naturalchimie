/** Texts of the interface, in ICU MessageFormat, from source/client/translation/<language>/<domain>.json. */
import { IntlMessageFormat } from "intl-messageformat";
import { Fragment, createElement, type ReactNode } from "react";
import type account from "../../translation/fr/account.json" with { type: "json" };
import type classes from "../../translation/fr/classes.json" with { type: "json" };
import type common from "../../translation/fr/common.json" with { type: "json" };
import type community from "../../translation/fr/community.json" with { type: "json" };
import type game from "../../translation/fr/game.json" with { type: "json" };
import type player from "../../translation/fr/player.json" with { type: "json" };
import type staff from "../../translation/fr/staff.json" with { type: "json" };
import type world from "../../translation/fr/world.json" with { type: "json" };
import { isText, type Text, type Told } from "@naturalchimie/common/text.ts";
import { formatYearly, longTime } from "./dates.ts";
import { language } from "./language.ts";

/** test/translation.test.ts compares the other languages with this one. */
const REFERENCE = "fr";
type Domains = {
  account: typeof account; classes: typeof classes; common: typeof common; community: typeof community;
  game: typeof game; player: typeof player; staff: typeof staff; world: typeof world;
};
/** Like "world.leave". */
export type TextId = { [D in keyof Domains]: `${D}.${keyof Domains[D] & string}` }[keyof Domains];

const files = import.meta.glob<Record<string, string>>("../../translation/*/*.json", { import: "default" });
const texts = new Map<string, string>();
const formats = new Map<string, IntlMessageFormat>();

/**
 * To await before any module that shows text is loaded. The long stories are not translated in every language:
 * a file which is missing is read in French, as the original game wrote it.
 */
export async function loadTexts(code: string = language.code) {
  await Promise.all(
    Object.keys(files).filter((path) => path.includes(`/${REFERENCE}/`)).map(async (reference) => {
      const load = files[reference.replace(`/${REFERENCE}/`, `/${code}/`)] ?? files[reference];
      const domain = /(\w+)\.json$/.exec(reference)![1];
      for (const [key, text] of Object.entries(await load())) texts.set(`${domain}.${key}`, text);
    }),
  );
}

function formatOf(id: string): IntlMessageFormat {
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

const lists = { sayAll: new Intl.ListFormat(language.locale, { type: "conjunction" }), sayAny: new Intl.ListFormat(language.locale, { type: "disjunction" }) };
/** What the server says by a key. */
function say(text: Text): string {
  if ("sayAll" in text) return lists.sayAll.format(text.sayAll.map(say));
  if ("sayAny" in text) return lists.sayAny.format(text.sayAny.map(say));
  if ("sayMoment" in text) return longTime(text.sayMoment);
  if ("sayYearly" in text) return formatYearly(text.sayYearly);
  const values = Object.entries(text.with ?? {}).map(([name, value]) => [name, typeof value === "object" ? say(value) : value]);
  // A page opened before an update of the game may lack a new text: its key is better than an error.
  return texts.has(text.say) ? (formatOf(text.say).format(Object.fromEntries(values)) as string) : text.say;
}

/** Puts an answer of the server in the reader's language. What players wrote is a plain string, left as it is. */
export function told<T>(answer: T): Told<T>;
export function told(answer: unknown): unknown {
  if (Array.isArray(answer)) return answer.map((item) => told(item));
  if (typeof answer !== "object" || answer === null) return answer;
  return isText(answer) ? say(answer) : Object.fromEntries(Object.entries(answer).map(([key, value]) => [key, told(value)]));
}

/** A text some things have and others do not. */
export const textOf = (id: string) => (texts.has(id) ? say({ say: id }) : null);

type Tag = (inside: ReactNode) => ReactNode;
const together = (parts: unknown) => createElement(Fragment, null, ...(Array.isArray(parts) ? parts : [parts]) as ReactNode[]);
const TAGS: Record<string, Tag> = { b: (inside) => <strong>{inside}</strong>, i: (inside) => <em>{inside}</em> };

/** A text with elements in it: `<b>` and `<i>` always work, `values` gives the others, like `link: (inside) => <a>{inside}</a>`. */
export function T({ id, values = {} }: { id: TextId; values?: Record<string, ReactNode | Tag> }) {
  const all = Object.entries({ ...TAGS, ...values }).map(([name, value]) => [name, typeof value === "function" ? (parts: unknown) => value(together(parts)) : value]);
  return together(formatOf(id).format(Object.fromEntries(all)));
}

const alphabet = new Intl.Collator(language.locale);
export const byName = (a: { name: string }, b: { name: string }) => alphabet.compare(a.name, b.name);

const numbers = new Intl.NumberFormat(language.locale);
export const formatNumber = (n: number) => numbers.format(n);

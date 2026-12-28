/**
 * How a route is declared. A schema validates what the browser sends and gives it its type:
 * `app.post(url, { schema: { body: object({ name: text(40) }) } }, (request) => request.body.name)`.
 */
import { MAX_USERNAME } from "@naturalchimie/common/limits.ts";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { FastifyBaseLogger, FastifyInstance, FastifyTypeProvider, RawServerDefault } from "fastify";

declare const VALUE: unique symbol;
/** A JSON schema that remembers the type it lets through. */
type Schema<T> = { readonly [VALUE]?: T };
export type ValueOf<S> = S extends Schema<infer T> ? T : never;

/** Not enumerable by the validator, which only sees string keys. */
const OPTIONAL = Symbol("optional");
type Optional<T> = Schema<T> & { readonly [OPTIONAL]: true };

const define = <T>(schema: object) => schema as Schema<T>;

export const text = (maxLength?: number) => define<string>({ type: "string", ...(maxLength && { maxLength }) });
/** Text a player writes: neither empty nor blank. */
export const writing = (maxLength: number) => define<string>({ type: "string", minLength: 1, maxLength, pattern: "\\S" });
export const pattern = ({ source }: RegExp) => define<string>({ type: "string", pattern: source });
export const secret = (minLength: number, maxLength: number) => define<string>({ type: "string", minLength, maxLength });
/** Like "2026-12-22". */
export const day = define<string>({ type: "string", format: "date" });
export const integer = (minimum?: number, maximum?: number) => define<number>({ type: "integer", ...(minimum !== undefined && { minimum }), ...(maximum !== undefined && { maximum }) });
export const flag = define<boolean>({ type: "boolean" });
export const oneOf = <const T extends string | number>(values: readonly T[]) => define<T>({ enum: values });
export const list = <T>(items: Schema<T>, limits: { minItems?: number; maxItems?: number; uniqueItems?: boolean }) => define<T[]>({ type: "array", items, ...limits });
/** Amounts by item, at least one of each. */
export const amounts = (perItem: number, limits: { minProperties?: number; maxProperties: number }) =>
  define<Record<string, number>>({ type: "object", ...limits, propertyNames: ITEM, additionalProperties: integer(1, perItem) });
export const orNull = <T extends string>(schema: Schema<T>) => define<T | null>({ ...schema, type: ["string", "null"] });

export const optional = <T>(schema: Schema<T>) => ({ ...schema, [OPTIONAL]: true }) as Optional<T>;
export const withDefault = <T>(schema: Schema<T>, value: NoInfer<T>) => define<T>({ ...schema, default: value });

type Properties = Record<string, Schema<unknown>>;
type Flat<T> = { [K in keyof T]: T[K] } & {};
type ObjectOf<P extends Properties> = Flat<
  { [K in keyof P as P[K] extends Optional<unknown> ? never : K]: ValueOf<P[K]> } & { [K in keyof P as P[K] extends Optional<unknown> ? K : never]?: ValueOf<P[K]> }
>;
export const object = <P extends Properties>(properties: P) =>
  define<ObjectOf<P>>({ type: "object", required: Object.keys(properties).filter((name) => !(OPTIONAL in properties[name])), additionalProperties: false, properties });
export const either = <A, B>(a: Schema<A>, b: Schema<B>) => define<A | B>({ oneOf: [a, b] });

/** The id of an item, a recipe or a place. */
export const ITEM = text(40);
export const USERNAME = text(MAX_USERNAME);
/** For routes on a single row, like `/api/letters/:id`. */
export const byId = object({ id: integer(1, Number.MAX_SAFE_INTEGER) });
/** For what Eternaltwin numbers. */
export const byUuid = object({ id: pattern(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/) });
export const pageNumber = integer(1, 100_000);

interface SchemaTypes extends FastifyTypeProvider {
  validator: this["schema"] extends Schema<infer T> ? T : unknown;
}
export type App = FastifyInstance<RawServerDefault, IncomingMessage, ServerResponse, FastifyBaseLogger, SchemaTypes>;

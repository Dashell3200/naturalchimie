/**
 * What the server says without knowing the reader's language: the key of a text of source/client/translation, like "errors.noPyram",
 * and what completes it. The browser turns it into words. What players wrote is a plain string, shown as it is.
 */
export type Text =
  | { say: string; with?: Record<string, string | number | Text> }
  /** « a, b et c », or « a, b ou c ». */
  | { sayAll: Text[] }
  | { sayAny: Text[] }
  /** An instant, in ISO format. */
  | { sayMoment: string }
  /** A date of every year, like "12-01". */
  | { sayYearly: string };

export const say = (key: string, values?: Record<string, string | number | Text>): Text => (values ? { say: key, with: values } : { say: key });
export const isText = (value: object): value is Text => "say" in value || "sayAll" in value || "sayAny" in value || "sayMoment" in value || "sayYearly" in value;

/** An answer of the server once its texts are in the reader's language. */
export type Told<T> = T extends Text ? string : T extends object ? { [K in keyof T]: Told<T[K]> } : T;

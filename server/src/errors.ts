import type { Text } from "@naturalchimie/common/text.ts";

/** Error whose text can be shown to the player. */
export class HttpError extends Error {
  readonly statusCode: number;
  readonly text: Text;
  constructor(statusCode: number, text: Text) {
    super(JSON.stringify(text));
    this.statusCode = statusCode;
    this.text = text;
  }
}

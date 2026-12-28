/** Asks Eternaltwin something in the name of a player, and tells them what it refuses. */
import { say } from "@naturalchimie/common/text.ts";
import type { AsPlayer, WithSession } from "./asPlayer.ts";
import { HttpError } from "../core/errors.ts";
import { ProviderError, type Scope } from "../core/eternaltwin.ts";
import type { PlayerTokens } from "../models/player/playerTokens.ts";

function explain(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  switch (error instanceof ProviderError ? error.status : 0) {
    case 400: case 422: return new HttpError(400, say("errors.providerInvalid"));
    case 403: return new HttpError(403, say("errors.providerRefused"));
    case 404: return new HttpError(404, say("errors.notFound"));
    case 409: return new HttpError(409, say("errors.wontRead"));
    case 429: return new HttpError(429, say("errors.tooManyMessages"));
    default: return new HttpError(502, say("errors.providerDown"));
  }
}

/** `call` receives null when the player has not allowed this, or no longer does. */
export type AsMember = <T>(request: WithSession, scope: Scope, call: (token: string | null) => Promise<T>) => Promise<T>;
export function actingAsMember(asPlayer: AsPlayer, tokens: PlayerTokens): AsMember {
  return async (request, scope, call) => {
    // The player's row is free again while Eternaltwin answers.
    const token = await asPlayer(request, (tx, player) => tokens.read(tx, player.user_id, scope));
    try {
      try {
        return await call(token);
      } catch (error) {
        if (!token || !(error instanceof ProviderError)) throw error;
        if (error.status === 401) await asPlayer(request, (tx, player) => tokens.keep(tx, player.user_id, null));
        else if (!error.lacksScope) throw error;
        return await call(null);
      }
    } catch (error) {
      throw explain(error);
    }
  };
}

/** For what cannot be done without the player's agreement. */
export function allowed(token: string | null): string {
  if (!token) throw new HttpError(403, say("errors.providerSignIn"));
  return token;
}

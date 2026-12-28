import { MAX_BATCH } from "@naturalchimie/common/engine/replay.ts";
import { api, ApiError, messageOf } from "../api.ts";
import type { Play } from "@naturalchimie/common/contract.ts";

/** Sends still in progress, including those of a page already left. */
const pending = new Set<Promise<void>>();
export const pendingActions = () => Promise.all(pending);

const RETRY_MS = [1000, 2000, 5000, 10000];

export type SyncState = { status: "ok" | "retrying" } | { status: "failed"; message: string };

/** Sends actions to the server in order, retrying after a disconnection. */
export class ActionSync {
  #sent: number;
  #actions: string;
  #running = false;
  readonly #play: Play;
  readonly #onState: (state: SyncState) => void;
  readonly #onFinished: (play: Play) => void;

  constructor(play: Play, onState: (state: SyncState) => void, onFinished: (play: Play) => void) {
    this.#play = play;
    this.#actions = play.actions;
    this.#sent = play.actions.length;
    this.#onState = onState;
    this.#onFinished = onFinished;
  }

  push(letter: string) {
    this.#actions += letter;
    if (this.#running) return;
    const run = this.#run().finally(() => pending.delete(run));
    pending.add(run);
  }

  async #run() {
    this.#running = true;
    let failures = 0;
    while (this.#sent < this.#actions.length) {
      const from = this.#sent;
      const actions = this.#actions.slice(from, from + MAX_BATCH);
      try {
        const play = await api<Play>("POST", `/api/plays/${this.#play.id}/actions`, { from, actions });
        this.#sent = from + actions.length;
        if (failures) this.#onState({ status: "ok" });
        failures = 0;
        if (play.status === "finished") this.#onFinished(play);
      } catch (error) {
        const temporary = error instanceof ApiError && (error.status === 0 || error.status === 429 || error.status >= 500);
        if (!temporary) {
          this.#onState({ status: "failed", message: messageOf(error) });
          return; // stays « in progress »: no other send could succeed
        }
        this.#onState({ status: "retrying" });
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]));
      }
    }
    this.#running = false;
  }
}

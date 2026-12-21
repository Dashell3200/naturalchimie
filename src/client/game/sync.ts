import { api, ApiError, messageOf, type Play } from "../api.ts";

/** Envois encore en cours, y compris ceux d'une page déjà quittée. */
const pending = new Set<Promise<void>>();
export const pendingDrops = () => Promise.all(pending);

const RETRY_MS = [1000, 2000, 5000, 10000];

export type SyncState = { status: "ok" | "retrying" } | { status: "failed"; message: string };

/** Envoie les coups au serveur dans l'ordre, en réessayant après une coupure. */
export class DropSync {
  #sent: number;
  #drops: string;
  #running = false;
  readonly #play: Play;
  readonly #onState: (state: SyncState) => void;
  readonly #onFinished: (play: Play) => void;

  constructor(play: Play, onState: (state: SyncState) => void, onFinished: (play: Play) => void) {
    this.#play = play;
    this.#drops = play.drops;
    this.#sent = play.drops.length;
    this.#onState = onState;
    this.#onFinished = onFinished;
  }

  push(letter: string) {
    this.#drops += letter;
    if (this.#running) return;
    const run = this.#run().finally(() => pending.delete(run));
    pending.add(run);
  }

  async #run() {
    this.#running = true;
    let failures = 0;
    while (this.#sent < this.#drops.length) {
      const from = this.#sent;
      const drops = this.#drops.slice(from, from + 500);
      try {
        const play = await api<Play>("POST", `/api/plays/${this.#play.id}/drops`, { from, drops });
        this.#sent = from + drops.length;
        if (failures) this.#onState({ status: "ok" });
        failures = 0;
        if (play.status === "finished") this.#onFinished(play);
      } catch (error) {
        const temporary = error instanceof ApiError && (error.status === 0 || error.status === 429 || error.status >= 500);
        if (!temporary) {
          this.#onState({ status: "failed", message: messageOf(error) });
          return; // reste « en cours » : aucun autre envoi ne pourrait réussir
        }
        this.#onState({ status: "retrying" });
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]));
      }
    }
    this.#running = false;
  }
}

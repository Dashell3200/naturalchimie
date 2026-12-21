import { useEffect, useMemo, useRef, useState } from "react";
import { pieceOffsets, type Piece } from "../../engine/game.ts";
import { CHAIN_LENGTH } from "../../engine/grid.ts";
import { replay } from "../../engine/replay.ts";
import { api, messageOf, type Play } from "../api.ts";
import { cellItem, formatNumber, ItemIcon, itemInfo, ItemList, plural } from "../items.tsx";
import { Board, BOARD_HEIGHT, BOARD_WIDTH } from "./board.ts";
import { ActionSync, type SyncState } from "./sync.ts";

type Props = { play: Play; onFinished: (play: Play) => void; onAbandoned: () => void };

const QUESTIONS = {
  row: "Choisissez une ligne.",
  column: "Choisissez une colonne.",
  cell: "Choisissez une case.",
  shift: "Faites glisser jusqu'à la bonne position.",
};

export function GameView({ play, onFinished, onAbandoned }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const board = useRef<Board>(null);
  const game = useMemo(() => replay(play.config, play.seed, play.actions), [play]);
  const snapshot = () => {
    const { score, level, queue, over, current, choice, effect, belt, rewards } = game.state;
    return { score, level, next: queue[0], over, current, choice, effect, belt: [...belt], rewards: { ...rewards } };
  };
  const [view, setView] = useState(snapshot);
  const [sync, setSync] = useState<SyncState>({ status: "ok" });
  const [error, setError] = useState("");

  useEffect(() => {
    // La fin s'affiche quand l'animation ET la vérification du serveur sont terminées.
    let result: Play | null = null;
    let settled = false;
    let active = true;
    const finish = () => result && settled && setTimeout(() => active && onFinished(result!), 900);

    // L'envoi continue si le joueur change de page : aucun coup n'est perdu.
    const sender = new ActionSync(play, (state) => active && setSync(state), (finished) => {
      result = finished;
      finish();
    });
    const current = new Board(
      game,
      (action) => sender.push(action),
      (isSettled) => {
        setView(snapshot());
        if (!isSettled || settled) return;
        settled = game.state.over;
        finish();
      },
    );
    board.current = current;
    current.mount(host.current!).catch(() => active && setError("Le jeu n'a pas pu s'afficher. Rechargez la page."));

    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const choosing = game.state.choice !== null;
      const actions: Record<string, () => unknown> = {
        ArrowLeft: () => current.move(-1),
        ArrowRight: () => current.move(1),
        ArrowUp: () => (choosing ? current.move(1) : current.rotate()),
        ArrowDown: () => (choosing ? current.move(-1) : current.drop()),
        ...(choosing && { Enter: () => current.drop(), " ": () => current.drop() }),
      };
      const slot = /^Digit([1-4])$/.exec(event.code);
      const action = slot ? () => current.use(Number(slot[1]) - 1) : actions[event.key];
      if (!action || (choosing && event.target instanceof HTMLButtonElement && !event.key.startsWith("Arrow"))) return;
      event.preventDefault();
      if (event.repeat && !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      void action();
    };
    addEventListener("keydown", onKey);
    return () => {
      active = false;
      removeEventListener("keydown", onKey);
      current.destroy();
    };
  }, [game]);

  const abandon = async () => {
    if (!confirm("Abandonner cette partie ? Le pyram ne sera pas rendu, le score et les gains seront perdus.")) return;
    try {
      await api("POST", `/api/plays/${play.id}/abandon`);
      onAbandoned();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const { chain } = play.config;
  const artefact = !view.over && view.current.length === 1 && typeof view.current[0] === "string" ? itemInfo(view.current[0]) : null;
  const confirmLabel = view.choice ? "Valider" : "Lâcher";
  return (
    <section className="game" aria-label={`Partie à : ${play.place}`}>
      <div className="board-frame">
        <div ref={host} className="board" style={{ aspectRatio: `${BOARD_WIDTH} / ${BOARD_HEIGHT}` }} />
        {view.over && <p className="board-message">Partie terminée</p>}
      </div>

      <aside className="game-side">
        <div className="panel score">
          <h2>Score</h2>
          <output aria-live="polite">{formatNumber(view.score)}</output>
        </div>
        <div className="panel next">
          <h2>Ensuite</h2>
          <NextPiece piece={view.next} chain={chain} />
        </div>
        {view.belt.length > 0 && (
          <div className="panel belt">
            <h2>Ceinture</h2>
            <div className="slots">
              {view.belt.map((id, i) => (
                <button key={i} disabled={!id || view.over || !!view.choice} onClick={() => board.current?.use(i)} title={id ? itemInfo(id).description : undefined}>
                  {id ? <ItemIcon id={id} /> : <span className="hint">Utilisé</span>}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="panel chain">
          <h2>Chaîne alchimique</h2>
          <ol>
            {chain.map((id, i) => (
              <li key={id} className={i < view.level ? "known" : "unknown"}>
                {i < view.level ? <ItemIcon id={`Elt(${id})`} /> : <span aria-label={`Élément ${i + 1} sur ${CHAIN_LENGTH}, à découvrir`}>?</span>}
              </li>
            ))}
          </ol>
        </div>
        {Object.keys(view.rewards).length > 0 && (
          <div className="panel rewards">
            <h2>Mis de côté</h2>
            <ItemList items={view.rewards} />
          </div>
        )}
      </aside>

      <div className="controls" role="group" aria-label="Commandes">
        <button onClick={() => board.current?.move(-1)} aria-label={view.choice ? "Choix précédent" : "Gauche"}>←</button>
        <button onClick={() => board.current?.rotate()} disabled={!!view.choice} aria-label="Tourner">↻</button>
        <button onClick={() => void board.current?.drop()} aria-label={confirmLabel}>{view.choice ? "✓" : "↓"}</button>
        <button onClick={() => board.current?.move(1)} aria-label={view.choice ? "Choix suivant" : "Droite"}>→</button>
      </div>

      <div className="game-foot">
        <div role="status" className="game-status">
          {artefact && <p><strong>{artefact.name.trim()}</strong> : {artefact.description}</p>}
          {view.choice && <p className="question">{QUESTIONS[view.choice.kind]} Flèches puis Entrée{view.choice.kind !== "shift" && ", ou touchez la grille"}.</p>}
          {view.effect && <p>{itemInfo(view.effect.by).name} : encore {plural(view.effect.left + (view.effect.kind === "same" ? 0 : 1), "coup")}.</p>}
        </div>
        {sync.status === "retrying" && <p role="status">Connexion perdue. Vos coups sont gardés et seront renvoyés.</p>}
        {sync.status === "failed" && <p role="alert" className="error">{sync.message}</p>}
        {error && <p role="alert" className="error">{error}</p>}
        <p className="hint">
          Flèches gauche et droite pour déplacer, haut pour tourner, bas pour lâcher.
          {view.belt.length > 0 && " Touche 1 pour que l'objet de la ceinture tombe juste après."}
        </p>
        {!view.over && <button className="link" onClick={abandon}>Abandonner la partie</button>}
      </div>
    </section>
  );
}

function NextPiece({ piece, chain }: { piece: Piece; chain: number[] }) {
  return (
    <div className={`next-piece${piece.length > 2 ? " big" : ""}`}>
      {pieceOffsets(piece, 0).map(({ dx, dy, cell }, i) => (
        <span key={i} style={{ gridColumn: dx + 1, gridRow: 2 - dy }}><ItemIcon id={cellItem(cell, chain)} /></span>
      ))}
    </div>
  );
}

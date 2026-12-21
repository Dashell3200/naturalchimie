import { useEffect, useMemo, useRef, useState } from "react";
import { CHAIN_LENGTH, NEUTRAL, type Cell } from "../../engine/game.ts";
import { encodeDrop, replay } from "../../engine/replay.ts";
import { api, messageOf, type Play } from "../api.ts";
import { elementImage, elementName, formatNumber } from "../elements.ts";
import { Board, BOARD_HEIGHT, BOARD_WIDTH } from "./board.ts";
import { DropSync, type SyncState } from "./sync.ts";

type Props = { play: Play; onFinished: (play: Play) => void; onAbandoned: () => void };

export function GameView({ play, onFinished, onAbandoned }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const board = useRef<Board>(null);
  const game = useMemo(() => replay(play.config, play.seed, play.drops), [play]);
  const snapshot = () => ({ score: game.state.score, level: game.state.level, next: game.state.next, over: game.state.over });
  const [view, setView] = useState(snapshot);
  const [sync, setSync] = useState<SyncState>({ status: "ok" });
  const [error, setError] = useState("");

  useEffect(() => {
    // La fin s'affiche quand l'animation ET la vérification du serveur sont terminées.
    let result: Play | null = null;
    let settled = false;
    const finish = () => result && settled && setTimeout(() => active && onFinished(result!), 900);
    let active = true;

    // L'envoi continue si le joueur change de page : aucun coup n'est perdu.
    const sender = new DropSync(play, (state) => active && setSync(state), (finished) => {
      result = finished;
      finish();
    });
    const current = new Board(
      game,
      (drop) => sender.push(encodeDrop(drop)),
      () => {
        setView(snapshot());
        settled = game.state.over;
        finish();
      },
    );
    board.current = current;
    current.mount(host.current!).catch(() => active && setError("Le jeu n'a pas pu s'afficher. Rechargez la page."));

    const onKey = (event: KeyboardEvent) => {
      const action = { ArrowLeft: () => current.move(-1), ArrowRight: () => current.move(1), ArrowUp: () => current.rotate(), ArrowDown: () => current.drop() }[event.key];
      if (!action || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      if (event.repeat && (event.key === "ArrowUp" || event.key === "ArrowDown")) return;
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
    if (!confirm("Abandonner cette partie ? Le pyram ne sera pas rendu et le score ne comptera pas.")) return;
    try {
      await api("POST", `/api/plays/${play.id}/abandon`);
      onAbandoned();
    } catch (e) {
      setError(messageOf(e));
    }
  };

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
          <div className="next-piece">{view.next.map((cell, i) => <CellImage key={i} cell={cell} chain={play.config.chain} />)}</div>
        </div>
        <div className="panel chain">
          <h2>Chaîne alchimique</h2>
          <ol>
            {play.config.chain.map((id, i) => (
              <li key={id} className={i < view.level ? "known" : "unknown"}>
                {i < view.level ? <img src={elementImage(id)} alt={elementName(id)} title={elementName(id)} /> : <span aria-label={`Élément ${i + 1} sur ${CHAIN_LENGTH}, à découvrir`}>?</span>}
              </li>
            ))}
          </ol>
        </div>
      </aside>

      <div className="controls" role="group" aria-label="Commandes">
        <button onClick={() => board.current?.move(-1)} aria-label="Gauche">←</button>
        <button onClick={() => board.current?.rotate()} aria-label="Tourner">↻</button>
        <button onClick={() => void board.current?.drop()} aria-label="Lâcher">↓</button>
        <button onClick={() => board.current?.move(1)} aria-label="Droite">→</button>
      </div>

      <div className="game-foot">
        {sync.status === "retrying" && <p role="status">Connexion perdue. Vos coups sont gardés et seront renvoyés.</p>}
        {sync.status === "failed" && <p role="alert" className="error">{sync.message}</p>}
        {error && <p role="alert" className="error">{error}</p>}
        <p className="hint">Flèches gauche et droite pour déplacer, haut pour tourner, bas pour lâcher.</p>
        {!view.over && <button className="link" onClick={abandon}>Abandonner la partie</button>}
      </div>
    </section>
  );
}

function CellImage({ cell, chain }: { cell: Cell; chain: number[] }) {
  if (cell === NEUTRAL) return <span className="neutral" role="img" aria-label="Bloc neutre" />;
  return <img src={elementImage(chain[cell])} alt={elementName(chain[cell])} />;
}

import { useEffect, useMemo, useRef, useState } from "react";
import { pieceOffsets, type Piece } from "../../engine/game.ts";
import { CHAIN_LENGTH } from "../../engine/grid.ts";
import { replay } from "../../engine/replay.ts";
import { gathered } from "../../engine/goals.ts";
import { ICE_LIMIT, type ModeState } from "../../engine/modes.ts";
import { api, messageOf, type Play } from "../api.ts";
import { cellItem, formatNumber, ItemIcon, itemInfo, ItemList, plural } from "../items.tsx";
import { Link } from "../router.tsx";
import { sceneImage } from "../Stage.tsx";
import { Board, BOARD_HEIGHT, BOARD_WIDTH } from "./board.ts";
import { GoalText } from "./goal.tsx";
import { ActionSync, type SyncState } from "./sync.ts";

type Props = { play: Play; onFinished: (play: Play) => void; onAbandoned: () => void };

const GOAL_TITLES = { score: "Marquez assez de points", chain: "Découvrez un nouvel élément", create: "Ayez ces éléments dans la grille", collect: "Ramassez ces objets" };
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
    const { score, level, queue, over, current, choice, effect, belt, rewards, mode } = game.state;
    return {
      score, level, next: queue[0], over, current, choice, effect, belt: [...belt], rewards: { ...rewards },
      mode: structuredClone(mode), canStop: game.canStop, gathered: play.config.goal ? gathered(play.config.goal, game.state) : {},
    };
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

  const { chain, goal } = play.config;
  const artefact = !view.over && view.current.length === 1 && typeof view.current[0] === "string" ? itemInfo(view.current[0]) : null;
  const confirmLabel = view.choice ? "Valider" : "Lâcher";
  const scene = sceneImage(play.placeId);
  return (
    <section className="game" aria-label={`Partie à : ${play.place}`}>
      <ol className="chain" aria-label="Chaîne alchimique">
        {chain.map((id, i) => (
          <li key={id}>
            {i < view.level ? <ItemIcon id={`Elt(${id})`} /> : <span className="item-icon"><img src="/elements/unknown.png" alt={`Élément ${i + 1} sur ${CHAIN_LENGTH}, à découvrir`} /></span>}
          </li>
        ))}
      </ol>

      <div className="client">
        <div className="client-main">
          <div className="board-frame">
            {scene && <img className="backdrop" src={scene} alt="" />}
            <div ref={host} className="board" style={{ aspectRatio: `${BOARD_WIDTH} / ${BOARD_HEIGHT}` }} />
            {view.over && <p className="board-message">Partie terminée</p>}
          </div>
          <div className="client-side">
            <h2 className="sr-only">Score</h2>
            <output className="score" aria-live="polite">{formatNumber(view.score)}</output>
            {play.goldScore !== null && (
              <p className={view.score >= play.goldScore ? "gold-score met" : "gold-score"} title="Score à atteindre pour l'aurification">{formatNumber(play.goldScore)}<i aria-hidden="true" /></p>
            )}
            <p className="client-place">{play.place}{play.isCup && <strong>Coupe des écoles</strong>}</p>
            <h2 className="sr-only">Pièce suivante</h2>
            <NextPiece piece={view.next} chain={chain} />
            <div className="pockets" role="group" aria-label="Ceinture">
              {[0, 1, 2, 3].map((i) => {
                const id = view.belt[i];
                if (i >= view.belt.length) return <img key={i} src={`/skin/pocket_${i + 1}.png`} alt="" />;
                return (
                  <button key={i} disabled={!id || view.over || !!view.choice} onClick={() => board.current?.use(i)} title={id ? itemInfo(id).description : "Poche vide"}>
                    {id && <ItemIcon id={id} />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <div className="client-foot">
          <div role="status" className="game-status">
            {artefact && <p><strong>{artefact.name.trim()}</strong> : {artefact.description}</p>}
            {view.choice && <p className="question">{QUESTIONS[view.choice.kind]} Flèches puis Entrée{view.choice.kind !== "shift" && ", ou touchez la grille"}.</p>}
            {view.effect && <p>{itemInfo(view.effect.by).name} : encore {plural(view.effect.left + (view.effect.kind === "same" ? 0 : 1), "coup")}.</p>}
          </div>
          {sync.status === "retrying" && <p role="status">Connexion perdue. Vos coups sont gardés et seront renvoyés.</p>}
          {sync.status === "failed" && <p role="alert" className="error">{sync.message}</p>}
          {error && <p role="alert" className="error">{error}</p>}
          <p className="hint">
            Gauche et droite pour déplacer, haut pour tourner, bas pour lâcher.
            {view.belt.length > 0 && " Touche 1 pour que l'objet de la ceinture tombe juste après."}
          </p>
          <p className="game-links"><Link href="/">Mettre en pause</Link>{!view.over && <button className="link" onClick={abandon}>Abandonner la partie</button>}</p>
        </div>
      </div>

      <div className="controls" role="group" aria-label="Commandes">
        <button onClick={() => board.current?.move(-1)} aria-label={view.choice ? "Choix précédent" : "Gauche"}>←</button>
        <button onClick={() => board.current?.rotate()} disabled={!!view.choice} aria-label="Tourner">↻</button>
        <button onClick={() => void board.current?.drop()} aria-label={confirmLabel}>{view.choice ? "✓" : "↓"}</button>
        <button onClick={() => board.current?.move(1)} aria-label={view.choice ? "Choix suivant" : "Droite"}>→</button>
      </div>

      <aside className="game-side">
        {goal && (
          <div className="panel">
            <GoalText title={GOAL_TITLES[goal.type]} goal={goal} chain={chain} have={view.gathered} />
            {view.canStop && <button className="primary" onClick={() => board.current?.stop()}>S'arrêter là</button>}
          </div>
        )}
        {view.mode && <div className="panel mode"><ModeGauge mode={view.mode} chain={chain} /></div>}
        {Object.keys(view.rewards).length > 0 && (
          <div className="panel rewards">
            <h2>Mis de côté</h2>
            <ItemList items={view.rewards} />
          </div>
        )}
      </aside>
    </section>
  );
}

const WINDS = { bottomLeft: "en bas à gauche", bottomRight: "en bas à droite", topLeft: "en haut à gauche", topRight: "en haut à droite" };

/** Règle propre au lieu, avec son compteur. */
function ModeGauge({ mode, chain }: { mode: ModeState; chain: number[] }) {
  switch (mode.mode) {
    case "ice":
      return (
        <>
          <h2>Froid</h2>
          <meter min={0} max={ICE_LIMIT} high={ICE_LIMIT - 2} optimum={0} value={mode.ice} aria-label="Froid" />
          <p>{mode.ice >= ICE_LIMIT ? "Transmutez à ce coup, sinon tout gèle !" : `Encore ${plural(ICE_LIMIT - mode.ice, "groupe")} avant le gel.`}</p>
        </>
      );
    case "wind":
      return (
        <>
          <h2>Vent</h2>
          <p className={`wind ${mode.corner}`}><i aria-hidden="true">↗</i> Le nouvel élément naît {WINDS[mode.corner]}.</p>
        </>
      );
    case "dig":
      return (
        <>
          <h2>Fouilles</h2>
          <p>Étage {mode.floor + 1}. Transmutez à côté des blocs pour les briser tous.</p>
        </>
      );
    case "mission":
      return (
        <>
          <h2>Mission</h2>
          <p className="wanted">{mode.wanted.map((e, i) => <ItemIcon key={i} id={cellItem(e, chain)} />)}</p>
          <p>Collez ces trois éléments. {mode.turns > 0 ? `Encore ${plural(mode.turns, "groupe")}.` : "Dernier groupe !"}</p>
        </>
      );
  }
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

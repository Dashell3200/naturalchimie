import { useEffect, useMemo, useRef, useState } from "react";
import { CHAIN_LENGTH, KNOWN_CHAIN } from "../../engine/grid.ts";
import { replay } from "../../engine/replay.ts";
import { gathered } from "../../engine/goals.ts";
import { ICE_LIMIT, type ModeState } from "../../engine/modes.ts";
import { api, messageOf } from "../api.ts";
import type { Play } from "../../contract.ts";
import { cellItem, formatNumber, ItemIcon, itemInfo, ItemList, plural } from "../items.tsx";
import { useHeldNotices } from "../Notices.tsx";
import { Link } from "../router.tsx";
import { placeMusic, sceneView } from "../Stage.tsx";
import { Board } from "./board.ts";
import { GoalText } from "./goal.tsx";
import { PausePanel, QuestDone } from "./overlays.tsx";
import { MAX_VOLUME, readSettings, Sound, type SoundSettings } from "./sound.ts";
import { ActionSync, type SyncState } from "./sync.ts";

type Props = { play: Play; onFinished: (play: Play) => void; onAbandoned: () => void };

const GOAL_TITLES = { score: "Marquez assez de points", chain: "Découvrez un nouvel élément", create: "Ayez ces éléments dans la grille", collect: "Ramassez ces objets" };
const QUESTIONS = {
  row: "Choisissez une ligne.",
  column: "Choisissez une colonne.",
  cell: "Choisissez une case.",
  roll: "Arrêtez la lumière sur l'élément à garder.",
  shift: "Faites glisser jusqu'à la bonne position.",
};

export function GameView({ play, onFinished, onAbandoned }: Props) {
  useHeldNotices();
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
  const sound = useRef<Sound>(null);
  const [audio, setAudio] = useState(readSettings);
  const change = (changes: Partial<SoundSettings>) => {
    sound.current?.change(changes);
    sound.current?.play("clic");
    setAudio({ ...audio, ...changes });
  };

  /** Ce que l'écran de départ attend du joueur, puis les panneaux posés sur le tableau. */
  const [waiting, setWaiting] = useState(play.actions === "" ? "Chargement du jeu" : null);
  const [paused, setPaused] = useState(false);
  const [asking, setAsking] = useState(false);
  const blocked = waiting !== null || paused || asking;
  const pausable = waiting === null && !view.over && !asking;
  const togglePause = () => {
    if (!pausable) return;
    board.current?.hold(0);
    if (board.current) board.current.paused = !paused;
    setPaused(!paused);
  };
  /** Lu par les écouteurs du clavier, posés une seule fois. */
  const live = useRef({ waiting, blocked, togglePause });
  live.current = { waiting, blocked, togglePause };

  useEffect(() => {
    // La fin s'affiche quand l'animation ET la vérification du serveur sont terminées.
    let result: Play | null = null;
    let settled = false;
    let active = true;
    let told = false;
    const finish = () => result && settled && setTimeout(() => active && onFinished(result!), 900);

    // L'envoi continue si le joueur change de page : aucun coup n'est perdu.
    const sender = new ActionSync(play, (state) => active && setSync(state), (finished) => {
      result = finished;
      finish();
    });
    const played = new Sound(play.isCup ? "cup" : placeMusic(play.placeId), readSettings());
    sound.current = played;
    const current = new Board(
      game,
      (action) => sender.push(action),
      (isSettled) => {
        setView(snapshot());
        if (!isSettled || settled) return;
        if (game.canStop && !told && !game.state.over) {
          told = true;
          current.hold(0);
          setAsking(true);
        }
        settled = game.state.over;
        finish();
      },
      { scene: sceneView(play.placeId), goldScore: play.goldScore, sound: played, intro: play.actions === "", onWaiting: (label) => active && setWaiting(label) },
    );
    board.current = current;
    current.mount(host.current!).catch(() => active && setError("Le jeu n'a pas pu s'afficher. Rechargez la page."));

    const slide = (direction: -1 | 1) => {
      current.move(direction);
      current.hold(direction);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || (event.target instanceof HTMLInputElement && event.target.type === "range")) return;
      if (live.current.waiting !== null) {
        if (event.target instanceof HTMLButtonElement || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        return current.begin();
      }
      if (event.key.toLowerCase() === "p" && !event.repeat) return live.current.togglePause();
      if (live.current.blocked) return;
      const choosing = game.state.choice !== null;
      const climb = (dy: -1 | 1) => {
        if (!choosing) return dy > 0 ? current.rotate() : current.drop();
        if (game.state.choice!.kind === "cell") return current.aimAt(0, dy);
        // Une colonne se valide aussi avec la flèche du bas, comme dans le jeu d'origine.
        return game.state.choice!.kind === "column" && dy < 0 ? current.drop() : current.move(dy);
      };
      const actions: Record<string, () => unknown> = {
        ArrowLeft: () => (choosing ? current.move(-1) : slide(-1)),
        ArrowRight: () => (choosing ? current.move(1) : slide(1)),
        ArrowUp: () => climb(1),
        ArrowDown: () => climb(-1),
        " ": () => (choosing ? current.drop() : current.rotate()),
        ...(choosing && { Enter: () => current.drop() }),
      };
      const slot = /^Digit([1-4])$/.exec(event.code);
      const action = slot ? () => current.use(Number(slot[1]) - 1) : actions[event.key];
      if (!action || (event.target instanceof HTMLButtonElement && !event.key.startsWith("Arrow") && !slot)) return;
      event.preventDefault();
      if (event.repeat && !(choosing && event.key.startsWith("Arrow"))) return;
      void action();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") current.hold(0);
    };
    const letGo = () => current.hold(0);
    addEventListener("keydown", onKey);
    addEventListener("keyup", onKeyUp);
    addEventListener("blur", letGo);
    return () => {
      active = false;
      removeEventListener("keydown", onKey);
      removeEventListener("keyup", onKeyUp);
      removeEventListener("blur", letGo);
      current.destroy();
      played.close();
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
  return (
    <section className="game" aria-label={`Partie à : ${play.place}`}>
      <ol className="chain" aria-label="Chaîne alchimique">
        {chain.map((id, i) => (
          <li key={id}>
            {i < Math.max(view.level, KNOWN_CHAIN) ? <ItemIcon id={`Elt(${id})`} /> : <span className="item-icon"><img src="/elements/unknown.png" alt={`Élément ${i + 1} sur ${CHAIN_LENGTH}, à découvrir`} /></span>}
          </li>
        ))}
      </ol>

      <div className="client">
        <div className="client-main">
          <div className="screen">
            <div ref={host} className="board" />
            <h2 className="sr-only">Score</h2>
            <output className="sr-only" aria-live="polite">{formatNumber(view.score)}{play.goldScore !== null && ` sur ${formatNumber(play.goldScore)} pour l'aurification`}</output>
            <p className="sr-only">Pièce suivante : {view.next.map((cell) => itemInfo(cellItem(cell, chain)).name).join(", ")}</p>
            {view.belt.map((id, i) => (
              <button
                key={i}
                className={`pocket pocket-${i + 1}`}
                disabled={!id || view.over || !!view.choice || blocked}
                onClick={(event) => {
                  event.currentTarget.blur();
                  board.current?.use(i);
                }}
                onPointerEnter={() => board.current?.hover(i, true)}
                onPointerLeave={() => board.current?.hover(i, false)}
                title={id ? `${itemInfo(id).name} : ${itemInfo(id).description}` : "Poche vide"}
                aria-label={id ? itemInfo(id).name : "Poche vide"}
              />
            ))}
            {!paused && <SoundButtons audio={audio} change={change} />}
            {waiting !== null && <button className="start" onClick={() => board.current?.begin()} aria-label={waiting} />}
            {paused && <PausePanel audio={audio} change={change} resume={togglePause} />}
            {asking && (
              <QuestDone
                fragile={goal?.type === "create"}
                answer={(stop) => {
                  setAsking(false);
                  if (stop) board.current?.stop();
                }}
              />
            )}
          </div>
        </div>
        <div className="client-foot">
          <p className="client-place">{play.place}{play.isCup && <strong>Coupe des écoles</strong>}</p>
          <div role="status" className="game-status">
            {artefact && <p><strong>{artefact.name.trim()}</strong> : {artefact.description}</p>}
            {view.choice && <p className="question">{QUESTIONS[view.choice.kind]} {view.choice.kind === "roll" ? "Espace, ou touchez la grille." : `Flèches puis Entrée${view.choice.kind === "shift" ? "" : ", ou touchez la grille"}.`}</p>}
            {view.effect && <p>{itemInfo(view.effect.by).name} : encore {plural(view.effect.left + (view.effect.kind === "same" ? 0 : 1), "coup")}.</p>}
          </div>
          {sync.status === "retrying" && <p role="status">Connexion perdue. Vos coups sont gardés et seront renvoyés.</p>}
          {sync.status === "failed" && <p role="alert" className="error">{sync.message}</p>}
          {error && <p role="alert" className="error">{error}</p>}
          <p className="hint">
            Gauche et droite pour déplacer, haut pour tourner, bas pour lâcher, P pour la pause.
            {view.belt.length > 0 && " Touche 1 pour que l'objet de la ceinture tombe juste après."}
          </p>
          <p className="game-links">{pausable && <button className="link" onClick={togglePause}>{paused ? "Reprendre" : "Pause"}</button>}<Link href="/">Quitter et finir plus tard</Link>{!view.over && <button className="link" onClick={abandon}>Abandonner la partie</button>}</p>
        </div>
      </div>

      <div className="controls" role="group" aria-label="Commandes">
        <button disabled={blocked} onClick={() => board.current?.move(-1)} aria-label={view.choice ? "Choix précédent" : "Gauche"}>←</button>
        <button onClick={() => board.current?.rotate()} disabled={!!view.choice || blocked} aria-label="Tourner">↻</button>
        <button disabled={blocked} onClick={() => void board.current?.drop()} aria-label={confirmLabel}>{view.choice ? "✓" : "↓"}</button>
        <button disabled={blocked} onClick={() => board.current?.move(1)} aria-label={view.choice ? "Choix suivant" : "Droite"}>→</button>
      </div>

      <aside className="game-side">
        {goal && (
          <div className="panel">
            <GoalText title={GOAL_TITLES[goal.type]} goal={goal} chain={chain} have={view.gathered} />
            {view.canStop && !asking && <button className="primary" onClick={() => board.current?.stop()}>S'arrêter là</button>}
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

/** Haut-parleur et pause du son, à leur place d'origine contre le tableau. */
function SoundButtons({ audio, change }: { audio: SoundSettings; change: (changes: Partial<SoundSettings>) => void }) {
  const [open, setOpen] = useState(false);
  const silent = audio.muted || audio.volume === 0;
  const icon = silent ? 4 : audio.volume <= 16 ? 3 : audio.volume <= 32 ? 2 : 1;
  return (
    <div className="sound">
      <button className="sound-pause" aria-pressed={audio.muted} title={audio.muted ? "Remettre le son" : "Couper le son"} onClick={(e) => { e.currentTarget.blur(); change({ muted: !audio.muted }); }}>
        <img src={`/skin/sound_${audio.muted ? "play" : "pause"}.webp`} alt={audio.muted ? "Remettre le son" : "Couper le son"} />
      </button>
      <button className="sound-volume" aria-expanded={open} title="Volume" onClick={(e) => { e.currentTarget.blur(); setOpen(!open); }}>
        <img src={`/skin/sound_vol${icon}.webp`} alt="Volume" />
      </button>
      {open && (
        <div className="sound-panel">
          <input type="range" min={0} max={MAX_VOLUME} value={audio.volume} aria-label="Volume" onPointerUp={(e) => e.currentTarget.blur()} onChange={(e) => change({ volume: Number(e.target.value), muted: false })} />
          <label><input type="checkbox" checked={audio.music} onChange={(e) => change({ music: e.target.checked })} /> Musique</label>
          <label><input type="checkbox" checked={audio.effects} onChange={(e) => change({ effects: e.target.checked })} /> Bruitages</label>
        </div>
      )}
    </div>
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

import { useEffect, useMemo, useRef, useState } from "react";
import { movesLeft } from "@naturalchimie/common/engine/artefacts.ts";
import { CHAIN_LENGTH, KNOWN_CHAIN } from "@naturalchimie/common/engine/grid.ts";
import { replay } from "@naturalchimie/common/engine/replay.ts";
import { gathered } from "@naturalchimie/common/engine/goals.ts";
import { ICE_LIMIT, type ModeState } from "@naturalchimie/common/engine/modes.ts";
import { api } from "../core/api.ts";
import type { Play } from "../core/answers.ts";
import { formatNumber, t, type TextId } from "../core/i18n.tsx";
import { cellItem, ItemIcon, itemInfo, ItemList } from "../components/items.tsx";
import { useHeldNotices } from "../components/Notices.tsx";
import { useAction, Failure } from "../core/requests.tsx";
import { Link } from "../core/router.tsx";
import { placeMusic, sceneView } from "../components/Stage.tsx";
import { Board } from "./board.ts";
import { GoalText } from "./goal.tsx";
import { PausePanel, QuestDone } from "./overlays.tsx";
import { MAX_VOLUME, readSettings, Sound, type SoundSettings } from "./sound.ts";
import { ActionSync, type SyncState } from "./sync.ts";

type Props = { play: Play; onFinished: (play: Play) => void; onAbandoned: () => void };

const GOAL_TITLES = { score: "game.goalScore", chain: "game.goalChain", create: "game.goalCreate", collect: "game.goalCollect" } as const;
const QUESTIONS = {
  row: "game.chooseRow",
  column: "game.chooseColumn",
  cell: "game.chooseCell",
  roll: "game.stopLight",
  shift: "game.slideToPosition",
} as const;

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
  const { run, error, setError } = useAction();
  const sound = useRef<Sound>(null);
  const [audio, setAudio] = useState(readSettings);
  const change = (changes: Partial<SoundSettings>) => {
    sound.current?.change(changes);
    sound.current?.play("click");
    setAudio({ ...audio, ...changes });
  };

  /** What the start screen expects from the player, then the panels laid over the board. */
  const [waiting, setWaiting] = useState(play.actions === "" ? t("game.loadingGame") : null);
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
  /** Read by the keyboard listeners, attached only once. */
  const live = useRef({ waiting, blocked, togglePause });
  live.current = { waiting, blocked, togglePause };

  useEffect(() => {
    // The end is shown when the animation AND the server's verification are done.
    let result: Play | null = null;
    let settled = false;
    let active = true;
    let told = false;
    const finish = () => result && settled && setTimeout(() => active && onFinished(result!), 900);

    // Sending continues if the player changes page: no move is lost.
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
    current.mount(host.current!).catch(() => active && setError(t("game.displayFailed")));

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
        // A column is also confirmed with the down arrow, as in the original game.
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
    if (!confirm(t("game.abandonConfirm"))) return;
    await run(async () => {
      await api("POST", `/api/plays/${play.id}/abandon`);
      onAbandoned();
    });
  };

  const { chain, goal } = play.config;
  const artefact = !view.over && view.current.length === 1 && typeof view.current[0] === "string" ? itemInfo(view.current[0]) : null;
  const confirmLabel = view.choice ? t("common.validate") : t("game.drop");
  return (
    <section className="game" aria-label={t("game.playAt", { place: play.place })}>
      <ol className="chain" aria-label={t("game.chain")}>
        {chain.map((id, i) => (
          <li key={id}>
            {i < Math.max(view.level, KNOWN_CHAIN) ? <ItemIcon id={`Elt(${id})`} /> : <span className="item-icon"><img src="/elements/unknown.png" alt={t("game.unknownElement", { index: i + 1, total: CHAIN_LENGTH })} /></span>}
          </li>
        ))}
      </ol>

      <div className="client">
        <div className="client-main">
          <div className="screen">
            <div ref={host} className="board" />
            <h2 className="sr-only">{t("game.score")}</h2>
            <output className="sr-only" aria-live="polite">{play.goldScore === null ? formatNumber(view.score) : t("game.scoreTowardsGold", { score: view.score, goal: play.goldScore })}</output>
            <p className="sr-only">{t("game.nextPiece", { names: view.next.map((cell) => itemInfo(cellItem(cell, chain)).name).join(", ") })}</p>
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
                title={id ? t("game.pocketItem", { name: itemInfo(id).name, description: itemInfo(id).description }) : t("common.emptyPocket")}
                aria-label={id ? itemInfo(id).name : t("common.emptyPocket")}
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
          <p className="client-place">{play.place}{play.isCup && <strong>{t("common.schoolCup")}</strong>}</p>
          <div role="status" className="game-status">
            {artefact && <p><strong>{artefact.name.trim()}</strong> : {artefact.description}</p>}
            {view.choice && <p className="question">{t(QUESTIONS[view.choice.kind])} {t(view.choice.kind === "roll" ? "game.spaceOrTouch" : view.choice.kind === "shift" ? "game.arrowsEnter" : "game.arrowsEnterOrTouch")}</p>}
            {view.effect && <p>{t("game.effectLeft", { name: itemInfo(view.effect.by).name, count: movesLeft(view.effect) })}</p>}
          </div>
          {sync.status === "retrying" && <p role="status">{t("game.connectionLost")}</p>}
          {sync.status === "failed" && <Failure text={sync.message} />}
          <Failure text={error} />
          <p className="hint">
            {t("game.keysHint")}
            {view.belt.length > 0 && ` ${t("game.beltHint")}`}
          </p>
          <p className="game-links">{pausable && <button className="link" onClick={togglePause}>{t(paused ? "common.resume" : "game.pause")}</button>}<Link href="/">{t("game.quitForLater")}</Link>{!view.over && <button className="link" onClick={abandon}>{t("game.abandon")}</button>}</p>
        </div>
      </div>

      <div className="controls" role="group" aria-label={t("game.controls")}>
        <button disabled={blocked} onClick={() => board.current?.move(-1)} aria-label={t(view.choice ? "game.previousChoice" : "game.left")}>←</button>
        <button onClick={() => board.current?.rotate()} disabled={!!view.choice || blocked} aria-label={t("game.rotate")}>↻</button>
        <button disabled={blocked} onClick={() => void board.current?.drop()} aria-label={confirmLabel}>{view.choice ? "✓" : "↓"}</button>
        <button disabled={blocked} onClick={() => board.current?.move(1)} aria-label={t(view.choice ? "game.nextChoice" : "game.right")}>→</button>
      </div>

      <aside className="game-side">
        {goal && (
          <div className="panel">
            <GoalText title={t(GOAL_TITLES[goal.type])} goal={goal} have={view.gathered} />
            {view.canStop && !asking && <button className="primary" onClick={() => board.current?.stop()}>{t("game.stopHere")}</button>}
          </div>
        )}
        {view.mode && <div className="panel mode"><ModeGauge mode={view.mode} chain={chain} /></div>}
        {Object.keys(view.rewards).length > 0 && (
          <div className="panel rewards">
            <h2>{t("game.setAside")}</h2>
            <ItemList items={view.rewards} />
          </div>
        )}
      </aside>
    </section>
  );
}

/** Loudspeaker and sound pause, in their original spot against the board. */
function SoundButtons({ audio, change }: { audio: SoundSettings; change: (changes: Partial<SoundSettings>) => void }) {
  const [open, setOpen] = useState(false);
  const silent = audio.muted || audio.volume === 0;
  const icon = silent ? 4 : audio.volume <= 16 ? 3 : audio.volume <= 32 ? 2 : 1;
  return (
    <div className="sound">
      <button className="sound-pause" aria-pressed={audio.muted} title={t(audio.muted ? "game.unmute" : "game.mute")} onClick={(e) => { e.currentTarget.blur(); change({ muted: !audio.muted }); }}>
        <img src={`/skin/sound_${audio.muted ? "play" : "pause"}.webp`} alt={t(audio.muted ? "game.unmute" : "game.mute")} />
      </button>
      <button className="sound-volume" aria-expanded={open} title={t("game.volume")} onClick={(e) => { e.currentTarget.blur(); setOpen(!open); }}>
        <img src={`/skin/sound_vol${icon}.webp`} alt={t("game.volume")} />
      </button>
      {open && (
        <div className="sound-panel">
          <input type="range" min={0} max={MAX_VOLUME} value={audio.volume} aria-label={t("game.volume")} onPointerUp={(e) => e.currentTarget.blur()} onChange={(e) => change({ volume: Number(e.target.value), muted: false })} />
          <label><input type="checkbox" checked={audio.music} onChange={(e) => change({ music: e.target.checked })} /> {t("game.music")}</label>
          <label><input type="checkbox" checked={audio.effects} onChange={(e) => change({ effects: e.target.checked })} /> {t("game.effects")}</label>
        </div>
      )}
    </div>
  );
}

const WINDS: Record<Extract<ModeState, { mode: "wind" }>["corner"], TextId> = { bottomLeft: "game.windBottomLeft", bottomRight: "game.windBottomRight", topLeft: "game.windTopLeft", topRight: "game.windTopRight" };

/** Rule specific to the place, with its counter. */
function ModeGauge({ mode, chain }: { mode: ModeState; chain: number[] }) {
  switch (mode.mode) {
    case "ice":
      return (
        <>
          <h2>{t("game.cold")}</h2>
          <meter min={0} max={ICE_LIMIT} high={ICE_LIMIT - 2} optimum={0} value={mode.ice} aria-label={t("game.cold")} />
          <p>{mode.ice >= ICE_LIMIT ? t("game.freezeNow") : t("game.beforeFreeze", { count: ICE_LIMIT - mode.ice })}</p>
        </>
      );
    case "wind":
      return (
        <>
          <h2>{t("game.wind")}</h2>
          <p className={`wind ${mode.corner}`}><i aria-hidden="true">↗</i> {t(WINDS[mode.corner])}</p>
        </>
      );
    case "dig":
      return (
        <>
          <h2>{t("game.dig")}</h2>
          <p>{t("game.digRule", { floor: mode.floor + 1 })}</p>
        </>
      );
    case "mission":
      return (
        <>
          <h2>{t("game.mission")}</h2>
          <p className="wanted">{mode.wanted.map((e, i) => <ItemIcon key={i} id={cellItem(e, chain)} />)}</p>
          <p>{t("game.missionRule", { turns: mode.turns })}</p>
        </>
      );
  }
}

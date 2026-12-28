/** Original panels laid over the board: pause and end of quest. */
import { useEffect, useRef, type KeyboardEvent } from "react";
import { MAX_VOLUME, type SoundSettings } from "./sound.ts";

type AudioProps = { audio: SoundSettings; change: (changes: Partial<SoundSettings>) => void };

export function PausePanel({ audio, change, resume }: AudioProps & { resume: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => button.current?.focus(), []);
  const toggle = (name: string, label: string, on: boolean, changes: Partial<SoundSettings>) => (
    <button className={`pause-toggle pause-${name}`} aria-pressed={on} title={label} onClick={() => change(changes)}>
      <img src={`/skin/game_${on ? "on" : "off"}.webp`} alt={label} />
    </button>
  );
  return (
    <div className="pause-panel" role="dialog" aria-modal="true" aria-label="Pause">
      <input type="range" min={0} max={MAX_VOLUME} value={audio.volume} aria-label="Volume" onChange={(e) => change({ volume: Number(e.target.value), muted: false })} />
      {toggle("sound", "Son", !audio.muted, { muted: !audio.muted })}
      {toggle("music", "Musique", audio.music, { music: !audio.music })}
      {toggle("effects", "Bruitages", audio.effects, { effects: !audio.effects })}
      <button ref={button} className="pause-resume" onClick={resume} aria-label="Reprendre" />
    </div>
  );
}

/** `fragile`: the requested elements are still in the grid and can be destroyed. */
export function QuestDone({ fragile, answer }: { fragile: boolean; answer: (stop: boolean) => void }) {
  const buttons = useRef<HTMLDivElement>(null);
  const focus = (n: number) => (buttons.current?.children[n] as HTMLButtonElement | undefined)?.focus();
  useEffect(() => focus(0), []);
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "ArrowLeft") focus(0);
    else if (event.key === "ArrowRight") focus(1);
    // The space bar rotates the pieces: it must not stop the play by accident.
    else if (event.key !== " ") return;
    event.preventDefault();
  };
  return (
    <div className={fragile ? "quest-ask fragile" : "quest-ask"} role="dialog" aria-modal="true" aria-label="Mission accomplie !" onKeyDown={onKey} onKeyUp={onKey}>
      <img className="quest-title" src="/skin/game_done.webp" alt="" />
      <div className="quest-window">
        <p className="sr-only">Vous pouvez arrêter la partie pour continuer votre quête.{fragile && " Si vous continuez, attention à ne pas détruire les éléments de votre mission."} Voulez-vous arrêter maintenant ?</p>
        <div ref={buttons}>
          <button onClick={() => answer(true)}>Oui</button>
          <button onClick={() => answer(false)}>Non</button>
        </div>
      </div>
    </div>
  );
}

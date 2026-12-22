/** Panneaux d'origine posés sur le tableau : la pause et la fin de quête. */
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

/** `fragile` : les éléments demandés sont encore dans la grille et peuvent être détruits. */
export function QuestDone({ fragile, answer }: { fragile: boolean; answer: (stop: boolean) => void }) {
  const buttons = useRef<HTMLDivElement>(null);
  const focus = (n: number) => (buttons.current?.children[n] as HTMLButtonElement | undefined)?.focus();
  useEffect(() => focus(0), []);
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "ArrowLeft") focus(0);
    else if (event.key === "ArrowRight") focus(1);
    // La barre d'espace tourne les pièces : elle ne doit pas arrêter la partie par mégarde.
    else if (event.key !== " ") return;
    event.preventDefault();
  };
  return (
    <div className={fragile ? "quest-done fragile" : "quest-done"} role="dialog" aria-modal="true" aria-label="Mission accomplie !" onKeyDown={onKey} onKeyUp={onKey}>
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

/** The cauldron or the hermetic well on a page: its drawing, its stock, and the same actions for the keyboard. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Quantities } from "@naturalchimie/common/quantities.ts";
import { t, type TextId } from "../core/i18n.tsx";
import { itemInfo } from "../components/items.tsx";
import { CAULDRON, WELL, type Vessel } from "./pot.ts";
import { CauldronScene, type SceneState } from "./scene.ts";

type Kind = { vessel: Vessel; backdrop: string; name: TextId; throwIn: TextId; pull: TextId; broken: TextId };
const KINDS: Record<"cauldron" | "well", Kind> = {
  cauldron: { vessel: CAULDRON, backdrop: "/scenes/gucaul.webp", name: "world.cauldron", throwIn: "world.throwInCauldron", pull: "world.pullToTransmute", broken: "world.cauldronBroken" },
  well: { vessel: WELL, backdrop: "/scenes/guwell.webp", name: "world.hermeticWell", throwIn: "world.throwInWell", pull: "world.pullToGive", broken: "world.wellBroken" },
};
type Options = {
  usable: Quantities;
  keeper?: string | null;
  /** Called when the player pulls the rope, with the mouse or the keyboard. */
  onPull: () => Promise<void>;
  onBroken: (message: string) => void;
};

export function useCauldron(kind: keyof typeof KINDS, { usable, keeper = null, onPull, onBroken }: Options) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<CauldronScene>(null);
  const [state, setState] = useState<SceneState>({ phase: "idle", waiting: false, ready: false, left: {} });
  const [loaded, setLoaded] = useState(false);
  const pull = useRef(onPull);
  pull.current = onPull;

  useEffect(() => {
    const { vessel, backdrop, broken } = KINDS[kind];
    const stage = new CauldronScene({
      canvas: canvas.current!,
      vessel,
      backdrop,
      still: matchMedia("(prefers-reduced-motion: reduce)").matches,
      onChange: setState,
      onPull: () => void pull.current(),
    });
    scene.current = stage;
    stage.start(usable, keeper).then(() => setLoaded(true), () => onBroken(t(broken)));
    return () => stage.close();
  }, []);
  // The stock changes after a recipe or a gift, or when a quest lends an ingredient.
  const stock = JSON.stringify(usable);
  useEffect(() => void (loaded && scene.current!.setStock(usable)), [stock, loaded]);

  return { kind, canvas, scene, state, loaded };
}

export function CauldronStage({ cauldron: { kind, canvas, scene, state }, idle, children }: { cauldron: ReturnType<typeof useCauldron>; idle: boolean; children?: ReactNode }) {
  /** True when the rope was pulled from the keyboard: the focus then follows. */
  const fromKeys = useRef(false);
  const { name, throwIn, pull } = KINDS[kind];
  return (
    <div className="cauldron-room">
      <canvas ref={canvas} aria-hidden="true" />
      {children}
      <div className="cauldron-keys" role="group" aria-label={t(name)}>
        {Object.entries(state.left).map(([id, left]) => (
          <button key={id} disabled={!idle || left < 1} onFocus={() => scene.current!.highlight(id)} onBlur={() => scene.current!.highlight(null)} onClick={() => scene.current!.drop(id)}>
            {t(throwIn, { item: itemInfo(id).name, left })}
          </button>
        ))}
        <button disabled={!idle || !state.ready} onClick={(e) => { fromKeys.current = e.detail === 0; scene.current!.pull(); }}>{t(pull)}</button>
        <button disabled={!idle || !state.ready} onClick={() => scene.current!.takeBack()}>{t("world.takeBack")}</button>
        {state.waiting && <button autoFocus={fromKeys.current} onClick={() => scene.current!.dismiss()}>{t("common.continue")}</button>}
      </div>
    </div>
  );
}

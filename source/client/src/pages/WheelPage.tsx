import { useEffect, useRef, useState, type CSSProperties } from "react";
import { WHEEL_PLACE } from "@naturalchimie/common/landmarks.ts";
import { api, useApi } from "../core/api.ts";
import type { Me, Spin, Wheel } from "../core/answers.ts";
import { t, T, type TextId } from "../core/i18n.tsx";
import { ItemIcon } from "../components/items.tsx";
import { pick } from "../utils/random.ts";
import { useAction, Failure, LoadingPage } from "../core/requests.tsx";
import { BackToGame } from "../core/router.tsx";
import { Conversation, useTalk } from "../components/Talk.tsx";
import { restAngle, startSpin, TICKS_PER_SECOND, type Motion } from "../utils/wheelMotion.ts";

const COMPLIMENTS: TextId[] = ["world.complimentCap", "world.complimentNiceCap", "world.complimentHeadgear"];

/** Places a drawing in the original scene, 500 wide and 300 high. */
const at = (x: number, y: number, width: number, height = width): CSSProperties => ({ left: `${x / 5}%`, top: `${y / 3}%`, width: `${width / 5}%`, height: `${height / 3}%` });
const turned = (angle: number) => ({ transform: `rotate(${angle}rad)` });
/** Centre and size of the four gears. */
const GEARS: [number, number, number][] = [[131.3, 93.2, 128], [369.55, 68.85, 108], [386.35, 185.7, 180], [61.95, 190.05, 84]];

type Result = Spin & { remark: TextId };

export function WheelPage({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  const { data, error: closed } = useApi<Wheel>("/api/wheel");
  const [owls, setOwls] = useState<number | null>(null);
  const [motion, setMotion] = useState<Motion>(() => ({ angle: restAngle("pyram3"), gears: [0, 0, 0, 0], blur: 0, wing: 0 }));
  const [spinning, setSpinning] = useState<Result | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const { run, busy, error } = useAction();
  const talk = useTalk(null);
  const target = useRef(0);

  const stop = () => {
    setMotion((m) => ({ ...m, angle: target.current, blur: 0, wing: 0 }));
    setResult(spinning);
    setSpinning(null);
  };
  useEffect(() => {
    if (!spinning) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return stop();
    const move = startSpin(motion, target.current);
    const start = performance.now();
    let done = 0;
    let frame = requestAnimationFrame(function draw(now) {
      const ticks = Math.floor(((now - start) / 1000) * TICKS_PER_SECOND);
      const next = move(Math.max(0, ticks - done));
      done = Math.max(done, ticks);
      if (!next) return stop();
      setMotion(next);
      frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, [spinning]);

  if (!data) return <LoadingPage error={closed}><BackToGame /></LoadingPage>;
  const left = owls ?? data.owls;

  // The title won and the cap only appear after the discussion.
  const finish = () => {
    setResult(null);
    void refresh();
  };
  const spin = () =>
    run(async () => {
      const won = await api<Spin>("POST", "/api/wheel/spin");
      target.current = restAngle(won.prize);
      setOwls(won.owls);
      setSpinning({ ...won, remark: won.hat ? "world.capBonus" : pick(COMPLIMENTS) });
    });

  return (
    <section className="page wheel-page">
      <h1>{t("world.wheelTitle")}</h1>
      <Failure text={error} />
      <Failure text={talk.error} />
      {talk.start ? (
        <Conversation start={talk.start} place={WHEEL_PLACE} username={me.username} onChange={refresh} onClose={talk.close} />
      ) : (
        <div className="wheel-scene">
          <div className="wheel-stage">
            <img src="/scenes/chouet.webp" alt="" className="wheel-decor" />
            <img src="/wheel/machine.webp" alt="" />
            <Gear index={2} angle={motion.gears[2]} />
            <img src="/wheel/rope.webp" alt="" />
            <Gear index={1} angle={motion.gears[1]} />
            <Gear index={0} angle={motion.gears[0]} />
            <Gear index={3} angle={motion.gears[3]} />
            <img src="/wheel/hubs.webp" alt="" />
            <img src="/wheel/shade.webp" alt="" className="overlay shade" />
            <img src="/wheel/legs.webp" alt="" />
            <img src="/wheel/main.webp" alt="" style={{ ...at(121.45, 23.7, 260), ...turned(motion.angle), opacity: 1 - 0.7 * motion.blur }} />
            <img src="/wheel/blur.webp" alt="" style={{ ...at(121.45, 23.7, 260), opacity: motion.blur }} />
            <img src="/wheel/wing.webp" alt="" className="wing" style={{ ...at(365.95, 112.75, 70, 50), ...turned(motion.wing) }} />
            <img src="/wheel/light.webp" alt="" className="overlay" />
            <img src="/wheel/front.webp" alt="" />
            <button className="wheel-button" style={at(9.25, 218.2, 70)} aria-label={t("world.spinWheel")} disabled={busy || spinning !== null || result !== null || left === 0} onClick={spin} />
            <img src={`/people/${result ? "kat-happy" : "kat"}.webp`} alt="" />
            <span className="wheel-stock" style={at(6, 176, 36)}><ItemIcon id="GodFather" /> <b>{left}</b></span>
            <img src="/wheel/frame.webp" alt="" />
          </div>
          {result && (
            <div className="bubble" role="status">
              <h2>Katarina</h2>
              <p><T id="world.wheelWon" values={{ prize: result.text }} /></p>
              <p>{t(result.remark)}</p>
            </div>
          )}
        </div>
      )}
      <div className="wheel-actions">
        {spinning && <button onClick={stop}>{t("world.seeResultNow")}</button>}
        {result && <button onClick={finish}>{t("world.endDiscussion")}</button>}
        {!spinning && !result && !talk.start && (
          <>
            <p>{left > 0 ? t("world.goldOwls", { count: left }) : t("world.needGoldOwl")}</p>
            <button disabled={talk.busy} onClick={() => talk.open("wheel")}>{t("world.talkToKatarina")}</button>
          </>
        )}
      </div>
      <p className="about school-gu">
        <T id="world.wheelStory" values={{ br: <br /> }} />
      </p>
      <BackToGame />
    </section>
  );
}

function Gear({ index, angle }: { index: number; angle: number }) {
  const [x, y, size] = GEARS[index];
  return <img src={`/wheel/w${index + 1}.webp`} alt="" style={{ ...at(x - size / 2, y - size / 2, size), ...turned(angle) }} />;
}

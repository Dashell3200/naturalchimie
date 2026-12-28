import { useEffect, useRef, useState, type CSSProperties } from "react";
import { api, messageOf, useApi } from "../api.ts";
import type { Me, Spin, Wheel } from "../../contract.ts";
import { ItemIcon, plural } from "../items.tsx";
import { BackToGame } from "../router.tsx";
import { Conversation, useTalk } from "../Talk.tsx";
import { restAngle, startSpin, TICKS_PER_SECOND, type Motion } from "../wheelMotion.ts";

const PLACE = "chouet";
const COMPLIMENTS = [
  "Je vois que vous portez fièrement votre casquette promo. Vous êtes vraiment magnifique, comme ça.",
  "Chouette casquette, en tout cas.",
  "J'adore votre couvre-chef, soit dit en passant.",
];
const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

/** Place un dessin dans la scène d'origine, large de 500 et haute de 300. */
const at = (x: number, y: number, width: number, height = width): CSSProperties => ({ left: `${x / 5}%`, top: `${y / 3}%`, width: `${width / 5}%`, height: `${height / 3}%` });
const turned = (angle: number) => ({ transform: `rotate(${angle}rad)` });
/** Centre et taille des quatre engrenages. */
const GEARS: [number, number, number][] = [[131.3, 93.2, 128], [369.55, 68.85, 108], [386.35, 185.7, 180], [61.95, 190.05, 84]];

type Result = Spin & { remark: string };

export function WheelPage({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  const { data, error: closed } = useApi<Wheel>("/api/wheel");
  const [owls, setOwls] = useState<number | null>(null);
  const [motion, setMotion] = useState<Motion>(() => ({ angle: restAngle("pyram3"), gears: [0, 0, 0, 0], blur: 0, wing: 0 }));
  const [spinning, setSpinning] = useState<Result | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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

  if (!data) return <section className="page"><p role={closed ? "alert" : undefined}>{closed || "Chargement…"}</p><BackToGame /></section>;
  const left = owls ?? data.owls;

  // Le titre gagné et la casquette n'apparaissent qu'après la discussion.
  const finish = () => {
    setResult(null);
    void refresh();
  };
  const spin = async () => {
    setBusy(true);
    try {
      const won = await api<Spin>("POST", "/api/wheel/spin");
      target.current = restAngle(won.prize);
      setOwls(won.owls);
      setError("");
      setSpinning({ ...won, remark: won.hat ? "Et en bonus, je vous offre cette magnifique casquette promo. Évitez les coups de soleil pendant vos alchimies grâce à Chouettex !" : pick(COMPLIMENTS) });
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };

  return (
    <section className="page wheel-page">
      <h1>La Chouette Roue de la Chance</h1>
      {[error, talk.error].filter(Boolean).map((e) => <p key={e} role="alert" className="error">{e}</p>)}
      {talk.start ? (
        <Conversation start={talk.start} place={PLACE} username={me.username} onChange={refresh} onClose={talk.close} />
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
            <button className="wheel-button" style={at(9.25, 218.2, 70)} aria-label="Lancer la roue pour une chouette d'or" disabled={busy || spinning !== null || result !== null || left === 0} onClick={spin} />
            <img src={`/people/${result ? "kat-happy" : "kat"}.webp`} alt="" />
            <span className="wheel-stock" style={at(6, 176, 36)}><ItemIcon id="GodFather" /> <b>{left}</b></span>
            <img src="/wheel/frame.webp" alt="" />
          </div>
          {result && (
            <div className="bubble" role="status">
              <h2>Katarina</h2>
              <p>Félicitations ! Vous gagnez <strong>{result.text}</strong> !</p>
              <p>{result.remark}</p>
            </div>
          )}
        </div>
      )}
      <div className="wheel-actions">
        {spinning && <button onClick={stop}>Voir le résultat tout de suite</button>}
        {result && <button onClick={finish}>Terminer la discussion</button>}
        {!spinning && !result && !talk.start && (
          <>
            <p>{left > 0 ? <>Vous avez {plural(left, "chouette")} d'or. Appuyez sur le gros bouton rouge !</> : "Il vous faut une chouette d'or pour lancer la roue."}</p>
            <button disabled={talk.busy} onClick={() => talk.open("wheel")}>Parler à Katarina</button>
          </>
        )}
      </div>
      <p className="about school-gu">
        Approchez approchez ! N'ayez pas peur ! La plantureuse Katarina et sa Chouette Roue de la Chance vous attendent !<br />
        Elles prodigueront leurs bienfaits à tous les alchimistes en échange d'une chouette d'or chouettex ! Succès, félicité et parties gratuites aux possesseurs de chouettes d'or !<br />
        <em>Katarina et sa Chouette Roue de la Chance vous sont proposées par les entreprises Chouettex.</em>
      </p>
      <BackToGame />
    </section>
  );
}

function Gear({ index, angle }: { index: number; angle: number }) {
  const [x, y, size] = GEARS[index];
  return <img src={`/wheel/w${index + 1}.webp`} alt="" style={{ ...at(x - size / 2, y - size / 2, size), ...turned(angle) }} />;
}

import { useEffect, useRef, useState } from "react";
import { api, messageOf, useApi } from "../api.ts";
import type { Bag, Donation, RaceInfo } from "../../contract.ts";
import type { Quantities } from "../../quantities.ts";
import { WELL } from "../cauldron/pot.ts";
import { CauldronScene, type SceneState } from "../cauldron/scene.ts";
import { formatNumber, ItemIcon, itemInfo } from "../items.tsx";
import { Link } from "../router.tsx";
import { NeedList, NotYet } from "./ClassRace.tsx";
import { Action } from "./KingdomPage.tsx";

type State = NonNullable<RaceInfo["state"]>;
type Objective = NonNullable<State["objective"]>;
/** Le puits hermétique, sous le Donjon K : on y jette ce que demande l'objectif de la classe. */
export function WellPage({ refresh }: { refresh: () => Promise<void> }) {
  const { data: info, error, reload: reloadRace } = useApi<RaceInfo>("/api/class/race");
  const { data: bag, reload: reloadBag } = useApi<Bag>("/api/inventory");
  const reload = async () => {
    await Promise.all([reloadRace(), reloadBag(), refresh()]);
  };
  const { state } = info ?? {};
  const objective = state?.objective;
  return (
    <section className="kingdom">
      <div className="here">
        <h1 className="sr-only">Puits hermétique</h1>
        {info && state && objective?.atWell && bag
          ? <Well level={state.level} objective={objective} owned={bag.items} onDone={reload} />
          : <div className="cauldron-room"><img src="/scenes/puits.webp" alt="" /></div>}
        <p className="about school-gu">
          Creusé par la Guilde jusqu'au plus profond du royaume, le puits hermétique est le seul moyen de stopper la rotation de la planète.<br />
          <strong>Protégez le royaume ! Participez à la lutte des classes !</strong><br />
          Les éléments alchimiques jetés dans le puits assurent notre avenir à tous !
        </p>
        {error && <p className="notice">{error}</p>}
        {info && !objective && <NotYet info={info} />}
        {state && objective && (
          <>
            <h2>Objectif {state.level + 1}</h2>
            <NeedList needs={objective.needs} />
            {!objective.atWell && <p className="notice">Vous n'êtes pas au Donjon K. <Link href="/royaume">Voir la carte</Link></p>}
          </>
        )}
      </div>
      <nav className="place-menu" aria-label="Que faire ici ?">
        <div className="plate school-gu"><p className="plate-name"><img src="/smileys/gu.gif" alt="" /> <span>Puits hermétique</span></p></div>
        <ul>
          <li><Action icon="up" href="/">Remonter à la surface</Action></li>
          <li><Action icon="rank" href="/classe/objectif">Objectif de la classe</Action></li>
        </ul>
      </nav>
    </section>
  );
}

function Well({ level, objective, owned, onDone }: { level: number; objective: Objective; owned: Quantities; onDone: () => Promise<void> }) {
  const { needs, offers, payment } = objective;
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<CauldronScene>(null);
  const [state, setState] = useState<SceneState>({ phase: "idle", waiting: false, ready: false, left: {} });
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [payments, setPayments] = useState(0);
  const [paying, setPaying] = useState(false);
  /** Vrai si la corde a été tirée au clavier : la suite se fait alors au clavier aussi. */
  const fromKeys = useRef(false);
  const usable = Object.fromEntries(Object.entries(owned).filter(([id, n]) => n > 0 && (id in offers || itemInfo(id).cauldron)));

  /** Dit ce que le don a changé. L'objectif impair donne un point de savoir, le pair un rouage. */
  const thank = ({ given, completed }: Donation) => {
    const total = Object.values(given).reduce((sum, n) => sum + n, 0);
    if (completed) return `Félicitations, vous avez rempli l'objectif d'ingrédients demandés ! Votre classe a gagné un ${level % 2 === 0 ? "point de savoir" : "rouage"}.`;
    return total ? "Vos ingrédients ont bien été pris en compte." : "Aucun ingrédient jeté dans le puits ne correspond à votre objectif. Vous n'avez rien perdu.";
  };
  const donate = (body: { items: Quantities; payments?: number }) => api<Donation>("POST", "/api/class/race/give", { level, ...body });

  const pull = async () => {
    const stage = scene.current!;
    setError("");
    setMessage("");
    const drained = stage.brew();
    try {
      const donation = await donate({ items: stage.drops });
      await drained;
      stage.spend(donation.used);
      await stage.judge(Object.keys(donation.given).length > 0);
      stage.finish();
      setMessage(thank(donation));
    } catch (e) {
      setError(messageOf(e));
      await drained;
      stage.settle();
      stage.finish();
    }
    await onDone();
  };
  const pay = async () => {
    setPaying(true);
    setError("");
    try {
      setMessage(thank(await donate({ items: {}, payments })));
      setPayments(0);
    } catch (e) {
      setError(messageOf(e));
    }
    await onDone();
    setPaying(false);
  };
  const onPull = useRef(pull);
  onPull.current = pull;

  useEffect(() => {
    const stage = new CauldronScene({
      canvas: canvas.current!,
      vessel: WELL,
      backdrop: "/scenes/guwell.webp",
      still: matchMedia("(prefers-reduced-motion: reduce)").matches,
      onChange: setState,
      onPull: () => void onPull.current(),
    });
    scene.current = stage;
    stage.start(usable, null).then(() => setLoaded(true), () => setError("Le puits n'a pas pu s'afficher. Rechargez la page."));
    return () => stage.close();
  }, []);
  const stock = JSON.stringify(usable);
  useEffect(() => void (loaded && scene.current!.setStock(usable)), [stock, loaded]);

  const idle = loaded && state.phase === "idle" && !paying;
  const asked = needs.map((n) => ({ item: n.item, quantity: Math.min(offers[n.item] ?? 0, Math.max(0, n.quantity - n.given)) })).filter((n) => n.quantity > 0);
  const swaps = Object.keys(offers).filter((id) => !needs.some((n) => n.item === id && n.given < n.quantity));
  return (
    <>
      <div className="cauldron-room">
        <canvas ref={canvas} aria-hidden="true" />
        <div className="cauldron-keys" role="group" aria-label="Puits hermétique">
          {Object.entries(state.left).map(([id, left]) => (
            <button key={id} disabled={!idle || left < 1} onFocus={() => scene.current!.highlight(id)} onBlur={() => scene.current!.highlight(null)} onClick={() => scene.current!.drop(id)}>
              Jeter dans le puits : {itemInfo(id).name} ({left})
            </button>
          ))}
          <button disabled={!idle || !state.ready} onClick={(e) => { fromKeys.current = e.detail === 0; scene.current!.pull(); }}>Tirer sur la corde pour donner</button>
          <button disabled={!idle || !state.ready} onClick={() => scene.current!.takeBack()}>Reprendre les ingrédients</button>
          {state.waiting && <button autoFocus={fromKeys.current} onClick={() => scene.current!.dismiss()}>Continuer</button>}
        </div>
      </div>
      <div role="status">{message && <p className="notice">{message}</p>}</div>
      {error && <p role="alert" className="error">{error}</p>}
      {asked.length > 0
        ? <p className="well-gift"><button disabled={!idle} onClick={() => scene.current!.dropAll(asked)}>Jeter tous les ingrédients demandés</button></p>
        : <p className="well-gift">Vous n'avez aucun des ingrédients demandés.</p>}
      {swaps.length > 0 && <p className="well-gift">Grâce aux savoirs de la classe, ces objets remplacent aussi un ingrédient : {swaps.map((id) => <span key={id}><ItemIcon id={id} label={false} /> {itemInfo(id).name} </span>)}</p>}
      {payment && (
        <p className="well-gift amount">
          <label>Bakchich : éléments à payer {formatNumber(payment)} kubors chacun <input type="number" min={0} max={9999} value={payments} onChange={(e) => setPayments(Math.max(0, Math.trunc(Number(e.target.value))))} /></label>
          <button disabled={!idle || payments === 0} onClick={() => void pay()}>Payer</button>
        </p>
      )}
    </>
  );
}

import { useState } from "react";
import { MAX_PAYMENTS } from "../../limits.ts";
import { api, messageOf, useApi } from "../api.ts";
import type { Bag, Donation, RaceInfo } from "../../contract.ts";
import type { Quantities } from "../../quantities.ts";
import { CauldronStage, useCauldron } from "../cauldron/Cauldron.tsx";
import { formatNumber, ItemIcon, itemInfo } from "../items.tsx";
import { useAction, Failure } from "../requests.tsx";
import { Link } from "../router.tsx";
import { NeedList, NotYet } from "./ClassRace.tsx";
import { Action } from "./KingdomPage.tsx";

type State = NonNullable<RaceInfo["state"]>;
type Objective = NonNullable<State["objective"]>;
/** The hermetic well, under the Donjon K: you throw into it what the class goal asks for. */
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
  const [message, setMessage] = useState("");
  const { run, busy: paying, error, setError } = useAction();
  const [payments, setPayments] = useState(0);
  const usable = Object.fromEntries(Object.entries(owned).filter(([id, n]) => n > 0 && (id in offers || itemInfo(id).cauldron)));

  /** Says what the donation changed. The odd goal gives a knowledge point, the even one a cogwheel. */
  const thank = ({ given, completed }: Donation) => {
    const total = Object.values(given).reduce((sum, n) => sum + n, 0);
    if (completed) return `Félicitations, vous avez rempli l'objectif d'ingrédients demandés ! Votre classe a gagné un ${level % 2 === 0 ? "point de savoir" : "rouage"}.`;
    return total ? "Vos ingrédients ont bien été pris en compte." : "Aucun ingrédient jeté dans le puits ne correspond à votre objectif. Vous n'avez rien perdu.";
  };
  const donate = (body: { items: Quantities; payments?: number }) => api<Donation>("POST", "/api/class/race/give", { level, ...body });

  const pull = async (): Promise<void> => {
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
  const pay = () =>
    run(async () => {
      try {
        setMessage(thank(await donate({ items: {}, payments })));
        setPayments(0);
      } finally {
        await onDone();
      }
    });
  const cauldron = useCauldron("well", { usable, onPull: pull, onBroken: setError });
  const { scene, state, loaded } = cauldron;

  const idle = loaded && state.phase === "idle" && !paying;
  const asked = needs.map((n) => ({ item: n.item, quantity: Math.min(offers[n.item] ?? 0, Math.max(0, n.quantity - n.given)) })).filter((n) => n.quantity > 0);
  const swaps = Object.keys(offers).filter((id) => !needs.some((n) => n.item === id && n.given < n.quantity));
  return (
    <>
      <CauldronStage cauldron={cauldron} idle={idle} />
      <div role="status">{message && <p className="notice">{message}</p>}</div>
      <Failure text={error} />
      {asked.length > 0
        ? <p className="well-gift"><button disabled={!idle} onClick={() => scene.current!.dropAll(asked)}>Jeter tous les ingrédients demandés</button></p>
        : <p className="well-gift">Vous n'avez aucun des ingrédients demandés.</p>}
      {swaps.length > 0 && <p className="well-gift">Grâce aux savoirs de la classe, ces objets remplacent aussi un ingrédient : {swaps.map((id) => <span key={id}><ItemIcon id={id} label={false} /> {itemInfo(id).name} </span>)}</p>}
      {payment && (
        <p className="well-gift amount">
          <label>Bakchich : éléments à payer {formatNumber(payment)} kubors chacun <input type="number" min={0} max={MAX_PAYMENTS} value={payments} onChange={(e) => setPayments(Math.max(0, Math.trunc(Number(e.target.value))))} /></label>
          <button disabled={!idle || payments === 0} onClick={() => void pay()}>Payer</button>
        </p>
      )}
    </>
  );
}

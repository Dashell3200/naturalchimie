import { useState } from "react";
import { MAX_PAYMENTS } from "@naturalchimie/common/limits.ts";
import { api, messageOf, useApi } from "../core/api.ts";
import type { Bag, Donation, RaceInfo } from "../core/answers.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";
import { CauldronStage, useCauldron } from "../cauldron/Cauldron.tsx";
import { t, T } from "../core/i18n.tsx";
import { ItemIcon, itemInfo } from "../components/items.tsx";
import { useAction, Failure } from "../core/requests.tsx";
import { Link } from "../core/router.tsx";
import { NeedList, NotYet } from "./ClassRace.tsx";
import { Action } from "./KingdomPage.tsx";

type State = NonNullable<RaceInfo["state"]>;
type Objective = NonNullable<State["objective"]>;
/** The hermetic well, under the Donjon K: you throw into it what the class goal asks for. */
export function WellPage({ refresh }: { refresh: () => Promise<void> }) {
  const { data: info, error: raceError, reload: reloadRace } = useApi<RaceInfo>("/api/class/race");
  const { data: bag, error: bagError, reload: reloadBag } = useApi<Bag>("/api/inventory");
  const error = raceError || bagError;
  const reload = async () => {
    await Promise.all([reloadRace(), reloadBag(), refresh()]);
  };
  const { state } = info ?? {};
  const objective = state?.objective;
  return (
    <section className="kingdom">
      <div className="here">
        <h1 className="sr-only">{t("world.hermeticWell")}</h1>
        {info && state && objective?.atWell && bag
          ? <Well level={state.level} objective={objective} owned={bag.items} onDone={reload} />
          : <div className="cauldron-room"><img src="/scenes/well.webp" alt="" /></div>}
        <p className="about school-gu">
          <T id="world.wellStory" values={{ br: <br /> }} />
        </p>
        {error && <p className="notice">{error}</p>}
        {info && !objective && <NotYet info={info} />}
        {state && objective && (
          <>
            <h2>{t("world.goalNumber", { number: state.level + 1 })}</h2>
            <NeedList needs={objective.needs} />
            {!objective.atWell && <p className="notice"><T id="world.notAtKeep" values={{ link: (inside) => <Link href="/royaume">{inside}</Link> }} /></p>}
          </>
        )}
      </div>
      <nav className="place-menu" aria-label={t("world.placeMenu")}>
        <div className="plate school-gu"><p className="plate-name"><img src="/smileys/gu.gif" alt="" /> <span>{t("world.hermeticWell")}</span></p></div>
        <ul>
          <li><Action icon="up" href="/">{t("world.backToSurface")}</Action></li>
          <li><Action icon="rank" href="/classe/objectif">{t("world.classGoal")}</Action></li>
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

  /** Says what the donation changed. */
  const thank = ({ given, prize }: Donation) => {
    const total = Object.values(given).reduce((sum, n) => sum + n, 0);
    if (prize) return t("world.goalCompleted", { reward: prize === "wheel" ? "cogwheel" : "knowledge" });
    return t(total ? "world.ingredientsCounted" : "world.ingredientsUseless");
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
        ? <p className="well-gift"><button disabled={!idle} onClick={() => scene.current!.dropAll(asked)}>{t("world.throwAllAsked")}</button></p>
        : <p className="well-gift">{t("world.noAskedIngredient")}</p>}
      {swaps.length > 0 && <p className="well-gift"><T id="world.substitutes" values={{ items: swaps.map((id) => <span key={id}><ItemIcon id={id} label={false} /> {itemInfo(id).name} </span>) }} /></p>}
      {payment && (
        <p className="well-gift amount">
          <label>{t("world.bribe", { cost: payment })} <input type="number" min={0} max={MAX_PAYMENTS} value={payments} onChange={(e) => setPayments(Math.max(0, Math.trunc(Number(e.target.value))))} /></label>
          <button disabled={!idle || payments === 0} onClick={() => void pay()}>{t("world.pay")}</button>
        </p>
      )}
    </>
  );
}

import { useState, type FormEvent } from "react";
import { hasRight, type Right, STEPS_BY_SCHOOL_RANK } from "@naturalchimie/common/classRules.ts";
import { useApi } from "../core/api.ts";
import type { OwnClass, RaceInfo, RaceScores } from "../core/answers.ts";
import { RaceBanner } from "../components/classes.tsx";
import { t, T, type TextId } from "../core/i18n.tsx";
import { ItemIcon, itemInfo } from "../components/items.tsx";
import { Loading, type Act } from "../core/requests.tsx";
import { Link } from "../core/router.tsx";

type Props = { data: OwnClass; act: Act; busy: boolean };
type State = NonNullable<RaceInfo["state"]>;
type Need = NonNullable<State["objective"]>["needs"][number];
type RaceProps = { info: RaceInfo; state: State; busy: boolean; run: (path: string, body?: object) => Promise<boolean>; can: (right: Right) => boolean };

/** Reads the class's race, and reloads it after each action. */
function useRace({ act, busy }: Props) {
  const { data: info, error, reload } = useApi<RaceInfo>("/api/class/race");
  const run = async (path: string, body?: object) => {
    const done = await act("POST", `/api/class/${path}`, body);
    await reload();
    return done;
  };
  const props = info && { info, busy, run, can: (right: Right) => hasRight(info.rights, right) };
  return { props, loading: <Loading error={error} /> };
}
export const NotYet = ({ info }: { info: RaceInfo }) => (
  <>
    <RaceBanner race={info.race} />
    <p>{info.blocked ?? t("classes.noLastRace")}</p>
  </>
);

// --- Objective ---

export function Objective(props: Props) {
  const { props: race, loading } = useRace(props);
  if (!race) return loading;
  const { state } = race.info;
  if (!state?.objective) return <NotYet info={race.info} />;
  return <CurrentObjective key={state.level} {...race} state={state} objective={state.objective} />;
}

export function NeedList({ needs }: { needs: Need[] }) {
  return (
    <ul className="objective">
      {needs.map((n) => (
        <li key={n.item}>
          <ItemIcon id={n.item} label={false} />
          <span className="bar">
            <i style={{ width: `${Math.min(100, (100 * n.given) / n.quantity)}%` }} />
            <span>{itemInfo(n.item).name}</span><b>{n.given} / {n.quantity}</b>
          </span>
          <span className="check">{n.given >= n.quantity && <img src="/skin/race/done.png" alt={t("classes.complete")} />}</span>
        </li>
      ))}
    </ul>
  );
}

function CurrentObjective({ info, state, objective: { needs, atWell }, busy, run, can }: RaceProps & { objective: NonNullable<State["objective"]> }) {
  return (
    <>
      <RaceBanner race={info.race} />
      <h2>{t("classes.objectiveTitle", { level: state.level + 1 })}</h2>
      <p>{t("classes.objectiveRule")}</p>
      <NeedList needs={needs} />
      <p className="notice">{t("classes.wellNotice")} {atWell ? <Link href="/puits">{t("world.goDownWell")}</Link> : <Link href="/royaume">{t("classes.seeMap")}</Link>}</p>
      <Jokers {...{ info, state, busy, run, can }} />
      <Actions {...{ info, state, busy, run, can }} needs={needs} />
      <Doublers {...{ info, busy, run }} />
    </>
  );
}

function Jokers({ state: { jokers }, busy, run, can }: RaceProps) {
  return (
    <section>
      <h3>{t("classes.jokers")}</h3>
      <div className="with-icon">
        <img src="/skin/race/joker.png" alt="" />
        <div>
          <p>{t("classes.jokersOwned", { count: jokers.owned })}</p>
          {can("tactician") ? (
            <>
              <p className="actions">
                <button disabled={busy || jokers.useBlocked !== null} onClick={() => confirm(t("classes.useJokerConfirm")) && run("race/joker/use")}>{t("classes.useJoker")}</button>
                <button disabled={busy || jokers.buyBlocked !== null} onClick={() => confirm(t("classes.buyJokerConfirm", { price: jokers.price })) && run("race/joker/buy")}>{t("classes.buyJoker", { price: jokers.price })}</button>
              </p>
              {[jokers.owned > 0 && jokers.useBlocked, jokers.buyBlocked].map((reason) => reason && <p key={reason} className="hint">{reason}</p>)}
            </>
          ) : <p className="hint">{t("classes.tacticiansRule")}</p>}
        </div>
      </div>
    </section>
  );
}

function Actions({ state, needs, busy, run }: RaceProps & { needs: Need[] }) {
  // An action that targets an ingredient appears only once, with the choice of ingredient.
  const targeted = new Map<string, { name: string; description: string; targets: { item: string; blocked: string | null }[] }>();
  for (const { item, actions } of needs) {
    for (const { id, name, description, blocked } of actions) {
      if (!targeted.has(id)) targeted.set(id, { name, description, targets: [] });
      targeted.get(id)!.targets.push({ item, blocked });
    }
  }
  if (state.actions.length + targeted.size === 0) return null;
  const act = (id: string, name: string, item?: string) => confirm(t("classes.useActionConfirm", { name })) && run("race/action", { id, ...(item && { item }) });
  const choose = (id: string, name: string) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void act(id, name, String(new FormData(event.currentTarget).get("item")));
  };
  return (
    <section>
      <h3>{t("classes.specialActions")}</h3>
      <ul className="race-actions">
        {state.actions.map(({ id, name, description, blocked }) => (
          <li key={id} className="with-icon">
            <img src={knowledgeImage(id)} alt="" />
            <div><strong>{name}</strong><p>{description}</p>{blocked ? <p className="hint">{blocked}</p> : <button disabled={busy} onClick={() => act(id, name)}>{t("classes.use")}</button>}</div>
          </li>
        ))}
        {[...targeted].map(([id, { name, description, targets }]) => {
          const open = targets.filter((target) => !target.blocked);
          return (
            <li key={id} className="with-icon">
              <img src={knowledgeImage(id)} alt="" />
              <div>
                <strong>{name}</strong><p>{description}</p>
                {open.length > 0 ? (
                  <form className="actions" onSubmit={choose(id, name)}>
                    <select name="item" aria-label={t("classes.ingredientFor", { name })}>{open.map((target) => <option key={target.item} value={target.item}>{itemInfo(target.item).name}</option>)}</select>
                    <button disabled={busy}>{t("classes.use")}</button>
                  </form>
                ) : <p className="hint">{targets[0].blocked}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const DOUBLES = [
  { what: "play", text: "classes.doublePlay" },
  { what: "brew", text: "classes.doubleBrew" },
] as const;
function Doublers({ info, busy, run }: Omit<RaceProps, "state" | "can">) {
  const available = DOUBLES.filter(({ what }) => info.doublers[what] > 0);
  if (available.length === 0) return null;
  return (
    <section>
      <h3>{t("classes.toShare")}</h3>
      <ul className="race-actions">
        {available.map(({ what, text }) => (
          <li key={what} className="with-icon"><img src={knowledgeImage(what === "play" ? "actpl" : "actrec")} alt="" /><div><p>{t(text, { count: info.doublers[what] })}</p><button disabled={busy} onClick={() => run("race/double", { what })}>{t("classes.double")}</button></div></li>
        ))}
      </ul>
    </section>
  );
}

// --- Knowledge tree ---

/** Images missing from the recovered pages, replaced by an item of the same theme. */
const REPLACED: Record<string, string> = {
  shine: "/elements/11.png", vigor: "/objects/pa.png", bakch: "/skin/kubor.gif", bours: "/skin/kubor.gif", hungry: "/objects/questobjchocapic.png", hot: "/elements/16.png",
  actpl: "/objects/questobjmenthol.png", score: "/elements/28.png",
};
const knowledgeImage = (id: string) => REPLACED[id] ?? `/skin/race/${id}.png`;

export function Knowledge(props: Props) {
  const { props: race, loading } = useRace(props);
  const [selected, setSelected] = useState<string | null>(null);
  if (!race) return loading;
  const { info, busy, run, can } = race;
  if (!info.state) return <NotYet info={info} />;
  const { tree, points, earned, spied } = info.state;
  const k = tree.find((o) => o.id === selected);
  const blocked = k && (!info.race.running ? t("classes.knowledgeOnlyInRace") : k.blocked ?? (!can("researcher") ? t("classes.researchersRule") : points === 0 ? t("classes.noKnowledgePoint") : null));
  return (
    <>
      <p>{t("classes.knowledgeIntro")}</p>
      <div className="scroll-x">
        <div className="knowledge">
          <h2>{t("classes.knowledges")}</h2>
          <p>{t("classes.pointsToSpend", { points, earned })}</p>
          <div className="knowledge-slots">
            {tree.map((o) => (
              <button
                key={o.id} aria-pressed={o.id === selected} className={o.level > 0 ? "learned" : o.blocked ? "closed" : ""} style={{ gridColumn: o.place[0] + 1, gridRow: o.place[1] + 1 }}
                aria-label={t("classes.knowledgeLevel", { name: o.name, level: o.level, max: o.max })} title={o.name} onClick={() => setSelected(o.id)}
              >
                <img src={knowledgeImage(o.id)} alt="" />
                <span>{o.level}/{o.max}</span>
                {tree.some((next) => next.after.includes(o.id)) && <i />}
              </button>
            ))}
          </div>
        </div>
      </div>
      {k && (
        <section className="panel" aria-live="polite">
          <h3>{k.name} ({k.level} / {k.max})</h3>
          {k.current && <p><T id="classes.knowledgeNow" values={{ effect: k.current }} /></p>}
          {k.next && <p><T id={k.level ? "classes.knowledgeNext" : "classes.knowledgeEffect"} values={{ effect: k.next }} /></p>}
          {blocked ? <p className="hint">{blocked}</p> : <button className="primary" disabled={busy} onClick={() => run("race/knowledge", { id: k.id })}>{t("classes.placePoint")}</button>}
        </section>
      )}
      {spied && <section className="panel"><h3>{t("classes.spiedKnowledge", { name: spied.name })}</h3><p>{spied.description}</p></section>}
    </>
  );
}

// --- Cogwheels and rewards ---

const LINE_NAMES: TextId[] = ["classes.firstLine", "classes.secondLine", "classes.thirdLine"];
const [FIRST, SECOND, THIRD, FOURTH] = STEPS_BY_SCHOOL_RANK;
const STEPS = Array.from({ length: FIRST }, (_, i) => i);

export function Wheels(props: Props) {
  const { props: race, loading } = useRace(props);
  const [lines, setLines] = useState([0, 0, 0]);
  if (!race) return loading;
  const { info, busy, run, can } = race;
  const { state } = info;
  const spent = lines[0] + lines[1] + lines[2];
  const reached = state?.rewards.filter((r) => r.step < lines[r.line]) ?? [];
  const move = (line: number, by: number) => setLines(lines.map((n, i) => (i === line ? n + by : n)));
  const validate = async () => {
    if (!confirm(t("classes.spendWheelsConfirm", { count: spent }))) return;
    if (await run("race/wheels", { lines })) setLines([0, 0, 0]);
  };
  return (
    <>
      <RaceBanner race={info.race} />
      {!state ? <p>{t("classes.noLastRace")}</p> : (
        <>
          <p>
            {info.race.running
              ? t("classes.wheelsRule", { first: FIRST, second: SECOND, third: THIRD, fourth: FOURTH })
              : t("classes.schoolFinished", { rank: state.schoolRank!, steps: state.maxSteps })}
            {state.rank && ` ${t("classes.classFinished", { rank: state.rank })}`}
          </p>
          <p className="with-icon"><img src="/skin/race/gear.png" alt="" /> <span>{t("classes.wheelsToPlace", { count: state.wheels - spent })}</span></p>
          <div className="scroll-x">
            <div className="wheels">
              {LINE_NAMES.map((key, line) => (
                <div key={key} role="group" aria-label={t("classes.lineWheels", { line: t(key), count: lines[line] })}>
                  <button className="wheel-move" disabled={lines[line] === 0} onClick={() => move(line, -1)} aria-label={t("classes.removeWheel", { line: t(key) })}><img src="/skin/race/minus.png" alt="" /></button>
                  {STEPS.map((step) => {
                    const reward = state.rewards.find((r) => r.line === line && r.step === step);
                    const on = step < lines[line];
                    return (
                      <span key={step} title={reward?.summary} className={`${on ? "on" : ""}${step >= state.maxSteps && !info.race.running ? " closed" : ""}`}>
                        <img src={`/skin/race/${on ? "notch-gold" : reward ? "tier" : "notch"}.png`} alt="" />
                      </span>
                    );
                  })}
                  <button className="wheel-move" disabled={info.race.running || !can("treasurer") || lines[line] >= state.maxSteps || spent >= state.wheels} onClick={() => move(line, 1)} aria-label={t("classes.addWheel", { line: t(key) })}><img src="/skin/race/plus.png" alt="" /></button>
                </div>
              ))}
            </div>
          </div>
          {!info.race.running && (can("treasurer") ? <p><button className="primary" disabled={busy || reached.length === 0} onClick={validate}>{t("classes.validateRewards")}</button></p> : <p className="hint">{t("classes.treasurersRule")}</p>)}
          <h2>{t("common.rewards")}</h2>
          <div className="reward-lines">
            {LINE_NAMES.map((name, line) => (
              <section key={name}>
                <h3>{t(name)}</h3>
                <ol>{state.rewards.filter((r) => r.line === line).map((r) => <li key={r.id} value={r.step + 1} className={reached.includes(r) ? "reached" : ""}>{r.summary}</li>)}</ol>
              </section>
            ))}
          </div>
        </>
      )}
      <Prizes {...race} />
    </>
  );
}

function Prizes({ info, busy, run, can }: Omit<RaceProps, "state">) {
  const award = (item: string) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run("race/award", { item, username: new FormData(event.currentTarget).get("username") });
  };
  if (info.prizes.length === 0) return null;
  return (
    <section>
      <h2>{t("classes.toDistribute")}</h2>
      <p>{t("classes.receiversRule")}</p>
      <ul className="race-actions">
        {info.prizes.map(({ item, name, quantity, isRecipe }) => (
          <li key={item} className="with-icon">
            {isRecipe ? <img src="/skin/sub_menu_grim.png" alt="" /> : <ItemIcon id={item} label={false} />}
            <div>
              <strong>{name} × {quantity}</strong>
              {can("treasurer") && info.receivers.length > 0 && (
                <form className="actions" onSubmit={award(item)}>
                  <select name="username" aria-label={t("classes.giveNamed", { name })}>{info.receivers.map((u) => <option key={u}>{u}</option>)}</select>
                  <button disabled={busy}>{t("classes.give")}</button>
                </form>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

// --- Chest reputation ---

export function ReputationGift(props: Props) {
  const { props: race } = useRace(props);
  const allowed = race?.info.state?.objective && race.info.state.reputations;
  if (!race || !allowed || (!allowed.guild && !allowed.school)) return null;
  const give = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    if (await race.run("chest/reputation", { target: values.get("target"), points: Number(values.get("points")) })) form.reset();
  };
  return (
    <form className="form" onSubmit={give}>
      <p>{t("classes.reputationStock", { guild: props.data.guildReputation, school: props.data.schoolReputation })}</p>
      <label>{t("classes.reputationToGive")}<select name="target">{allowed.guild && <option value="guild">{t("classes.guild")}</option>}{allowed.school && <option value="school">{t("classes.yourSchool")}</option>}</select></label>
      <label>{t("classes.pointsLabel")}<input name="points" type="number" required min={1} /></label>
      <button disabled={race.busy}>{t("classes.giveReputation")}</button>
    </form>
  );
}

// --- Ranking ---

export function Ranking() {
  const { data, error } = useApi<RaceScores>("/api/race");
  if (!data) return <Loading error={error} />;
  return (
    <>
      <RaceBanner race={data.race} />
      <h2>{t("classes.schools")}</h2>
      <ol className="school-scores">{data.schools.map((s) => <li key={s.school} value={s.rank}><strong>{s.name}</strong> <span>{t("classes.points", { count: s.points })}</span></li>)}</ol>
      <h2>{t("classes.allClasses")}</h2>
      {data.classes.length === 0 ? <p>{t("classes.noObjectiveYet")}</p> : (
        <table className="class-list">
          <thead><tr><th>{t("classes.columnRank")}</th><th>{t("common.class")}</th><th>{t("common.school")}</th><th>{t("classes.columnObjectives")}</th></tr></thead>
          <tbody>{data.classes.map((c) => <tr key={c.id}><td>{c.rank}</td><td><Link href={`/classes/${c.id}`}>{c.name}</Link></td><td>{data.schools.find((s) => s.school === c.school)!.name}</td><td>{c.level}</td></tr>)}</tbody>
        </table>
      )}
    </>
  );
}

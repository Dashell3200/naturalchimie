import { useState, type FormEvent } from "react";
import { hasRight, type Right } from "../../classRights.ts";
import { useApi, type OwnClass, type Quantities, type RaceInfo, type RaceScores } from "../api.ts";
import { RaceBanner } from "../classes.tsx";
import { byOrder, formatNumber, ItemIcon, itemInfo, plural } from "../items.tsx";
import { Link } from "../router.tsx";

type Act = (method: "POST" | "DELETE", url: string, body?: object) => Promise<void>;
type Props = { data: OwnClass; act: Act; busy: boolean };
type State = NonNullable<RaceInfo["state"]>;
type RaceProps = { info: RaceInfo; state: State; busy: boolean; run: (path: string, body?: object) => Promise<void>; can: (right: Right) => boolean };

/** Lit la lutte de la classe, et la relit après chaque action. */
function useRace({ act, busy }: Props) {
  const { data: info, error, reload } = useApi<RaceInfo>("/api/class/race");
  const run = async (path: string, body?: object) => {
    await act("POST", `/api/class/${path}`, body);
    await reload();
  };
  const props = info && { info, busy, run, can: (right: Right) => hasRight(info.rights, right) };
  return { props, loading: <p role={error ? "alert" : undefined}>{error || "Chargement…"}</p> };
}
const NotYet = ({ info }: { info: RaceInfo }) => (
  <>
    <RaceBanner race={info.race} />
    <p>{info.blocked ?? "Votre classe n'a pas participé à la dernière lutte."}</p>
  </>
);

// --- Objectif ---

export function Objective(props: Props) {
  const { props: race, loading } = useRace(props);
  if (!race) return loading;
  const { state } = race.info;
  if (!state?.objective) return <NotYet info={race.info} />;
  return <CurrentObjective key={state.level} {...race} state={state} objective={state.objective} />;
}

function CurrentObjective({ info, state, objective, busy, run, can }: RaceProps & { objective: NonNullable<State["objective"]> }) {
  const { needs, offers, payment, atWell } = objective;
  const [gift, setGift] = useState<Quantities>({});
  const [payments, setPayments] = useState(0);
  const remaining = (item: string) => {
    const need = needs.find((n) => n.item === item);
    return need ? need.quantity - need.given : 0;
  };
  const direct = Object.keys(offers).filter((item) => remaining(item) > 0);
  const swaps = Object.keys(offers).filter((item) => remaining(item) <= 0).sort(byOrder);
  const items = Object.fromEntries(Object.entries(gift).filter(([, n]) => n > 0));
  const give = async () => {
    await run("race/give", { level: state.level, items, payments });
    setGift({});
    setPayments(0);
  };
  const amount = (item: string, max: number) => (
    <label className="amount">Donner <input type="number" min={0} max={max} value={gift[item] ?? 0} aria-label={`Donner : ${itemInfo(item).name}`} onChange={(e) => setGift({ ...gift, [item]: Math.max(0, Math.min(max, Math.trunc(Number(e.target.value)))) })} /> / {max}</label>
  );
  return (
    <>
      <RaceBanner race={info.race} />
      <h2>Objectif {state.level + 1}</h2>
      <p>Réunissez tous ces ingrédients. Chaque objectif accompli rapporte un point de savoir ou un rouage à la classe, et des points à votre école.</p>
      <ul className="objective">
        {needs.map((n) => (
          <li key={n.item}>
            <ItemIcon id={n.item} label={false} />
            <span className="bar">
              <i style={{ width: `${Math.min(100, (100 * n.given) / n.quantity)}%` }} />
              <span>{itemInfo(n.item).name}</span><b>{n.given} / {n.quantity}</b>
            </span>
            <span className="check">{n.given >= n.quantity && <img src="/skin/race/fait.png" alt="Complet" />}</span>
            {atWell && direct.includes(n.item) && amount(n.item, Math.min(offers[n.item], remaining(n.item)))}
          </li>
        ))}
      </ul>
      {atWell ? (
        <section className="panel">
          <h3>Le puits hermétique</h3>
          {direct.length + swaps.length === 0 && !payment && <p>Vous n'avez aucun des ingrédients demandés.</p>}
          {swaps.length > 0 && (
            <>
              <p>Grâce aux savoirs de la classe, ces objets remplacent aussi un ingrédient :</p>
              <ul className="swaps">{swaps.map((item) => <li key={item}><ItemIcon id={item} label={false} /> {itemInfo(item).name} {amount(item, offers[item])}</li>)}</ul>
            </>
          )}
          {payment && <label className="amount">Bakchich : éléments à payer {formatNumber(payment)} kubors chacun <input type="number" min={0} max={9999} value={payments} onChange={(e) => setPayments(Math.max(0, Math.trunc(Number(e.target.value))))} /></label>}
          <p className="actions">
            <button className="primary" disabled={busy || (Object.keys(items).length === 0 && payments === 0)} onClick={give}>Jeter dans le puits</button>
            {direct.length > 0 && <button disabled={busy} onClick={() => setGift({ ...gift, ...Object.fromEntries(direct.map((item) => [item, Math.min(offers[item], remaining(item))])) })}>Choisir tous les ingrédients demandés</button>}
          </p>
          <p className="hint">Un don ne se reprend pas. Ce qui ne sert à rien n'est pas pris.</p>
        </section>
      ) : <p className="notice">Les dons se font au puits hermétique, au Donjon K. <Link href="/royaume">Voir la carte</Link></p>}
      <Jokers {...{ info, state, busy, run, can }} />
      <Actions {...{ info, state, busy, run, can }} needs={needs} />
      <Doublers {...{ info, busy, run }} />
    </>
  );
}

function Jokers({ state: { jokers }, busy, run, can }: RaceProps) {
  return (
    <section>
      <h3>Jokers</h3>
      <div className="with-icon">
        <img src="/skin/race/joker.png" alt="" />
        <div>
          <p>{jokers.owned > 0 ? `Votre classe a ${plural(jokers.owned, "joker")}.` : "Votre classe n'a pas de joker."} Un joker complète le dernier ingrédient d'un objectif.</p>
          {can("tactician") ? (
            <>
              <p className="actions">
                <button disabled={busy || jokers.useBlocked !== null} onClick={() => confirm("Utiliser un joker pour finir cet objectif ?") && run("race/joker/use")}>Utiliser un joker</button>
                <button disabled={busy || jokers.buyBlocked !== null} onClick={() => confirm(`Acheter un joker pour ${formatNumber(jokers.price)} kubors du coffre ?`) && run("race/joker/buy")}>Acheter pour {formatNumber(jokers.price)} kubors</button>
              </p>
              {[jokers.owned > 0 && jokers.useBlocked, jokers.buyBlocked].map((reason) => reason && <p key={reason} className="hint">{reason}</p>)}
            </>
          ) : <p className="hint">Les tacticiens achètent et utilisent les jokers.</p>}
        </div>
      </div>
    </section>
  );
}

type NeedView = NonNullable<State["objective"]>["needs"][number];
function Actions({ state, needs, busy, run }: RaceProps & { needs: NeedView[] }) {
  // Une action qui vise un ingrédient n'apparaît qu'une fois, avec le choix de l'ingrédient.
  const targeted = new Map<string, { name: string; description: string; targets: { item: string; blocked: string | null }[] }>();
  for (const { item, actions } of needs) {
    for (const { id, name, description, blocked } of actions) {
      if (!targeted.has(id)) targeted.set(id, { name, description, targets: [] });
      targeted.get(id)!.targets.push({ item, blocked });
    }
  }
  if (state.actions.length + targeted.size === 0) return null;
  const act = (id: string, name: string, item?: string) => confirm(`Utiliser « ${name} » ?`) && run("race/action", { id, ...(item && { item }) });
  const choose = (id: string, name: string) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void act(id, name, String(new FormData(event.currentTarget).get("item")));
  };
  return (
    <section>
      <h3>Actions spéciales</h3>
      <ul className="race-actions">
        {state.actions.map(({ id, name, description, blocked }) => (
          <li key={id} className="with-icon">
            <img src={knowledgeImage(id)} alt="" />
            <div><strong>{name}</strong><p>{description}</p>{blocked ? <p className="hint">{blocked}</p> : <button disabled={busy} onClick={() => act(id, name)}>Utiliser</button>}</div>
          </li>
        ))}
        {[...targeted].map(([id, { name, description, targets }]) => {
          const open = targets.filter((t) => !t.blocked);
          return (
            <li key={id} className="with-icon">
              <img src={knowledgeImage(id)} alt="" />
              <div>
                <strong>{name}</strong><p>{description}</p>
                {open.length > 0 ? (
                  <form className="actions" onSubmit={choose(id, name)}>
                    <select name="item" aria-label={`Ingrédient pour ${name}`}>{open.map((t) => <option key={t.item} value={t.item}>{itemInfo(t.item).name}</option>)}</select>
                    <button disabled={busy}>Utiliser</button>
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
  { what: "play", text: "Doublez les éléments gagnés pendant votre dernière partie." },
  { what: "brew", text: "Doublez le résultat de votre dernière recette." },
] as const;
function Doublers({ info, busy, run }: Omit<RaceProps, "state" | "can">) {
  const available = DOUBLES.filter(({ what }) => info.doublers[what] > 0);
  if (available.length === 0) return null;
  return (
    <section>
      <h3>À partager</h3>
      <ul className="race-actions">
        {available.map(({ what, text }) => (
          <li key={what} className="with-icon"><img src={knowledgeImage(what === "play" ? "actpl" : "actrec")} alt="" /><div><p>{text} Il en reste {info.doublers[what]}.</p><button disabled={busy} onClick={() => run("race/double", { what })}>Doubler</button></div></li>
        ))}
      </ul>
    </section>
  );
}

// --- Arbre des savoirs ---

/** Images absentes des pages retrouvées, remplacées par un objet du même thème. */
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
  const blocked = k && (!info.race.running ? "Les savoirs s'apprennent pendant la lutte." : k.blocked ?? (!can("researcher") ? "Les chercheurs placent les points de savoir." : points === 0 ? "Votre classe n'a pas de point de savoir à dépenser." : null));
  return (
    <>
      <p>Choisissez un savoir pour lire ses effets. Tous ces savoirs disparaissent à la fin de la lutte.</p>
      <div className="scroll-x">
        <div className="knowledge">
          <h2>Savoirs</h2>
          <p>{plural(points, "point")} à dépenser, {earned} au total</p>
          <div className="knowledge-slots">
            {tree.map((o) => (
              <button
                key={o.id} aria-pressed={o.id === selected} className={o.level > 0 ? "learned" : o.blocked ? "closed" : ""} style={{ gridColumn: o.place[0] + 1, gridRow: o.place[1] + 1 }}
                aria-label={`${o.name}, ${o.level} sur ${o.max}`} title={o.name} onClick={() => setSelected(o.id)}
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
          {k.current && <p><strong>Maintenant :</strong> {k.current}</p>}
          {k.next && <p><strong>{k.level ? "Point suivant" : "Effet"} :</strong> {k.next}</p>}
          {blocked ? <p className="hint">{blocked}</p> : <button className="primary" disabled={busy} onClick={() => run("race/knowledge", { id: k.id })}>Placer un point</button>}
        </section>
      )}
      {spied && <section className="panel"><h3>Savoir espionné : {spied.name}</h3><p>{spied.description}</p></section>}
    </>
  );
}

// --- Rouages et récompenses ---

const LINE_NAMES = ["Première ligne", "Deuxième ligne", "Troisième ligne"];
const STEPS = Array.from({ length: 14 }, (_, i) => i);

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
    if (!confirm(`Dépenser ${plural(spent, "rouage")} pour ces récompenses ? Ce choix est définitif.`)) return;
    await run("race/wheels", { lines });
    setLines([0, 0, 0]);
  };
  return (
    <>
      <RaceBanner race={info.race} />
      {!state ? <p>Votre classe n'a pas participé à la dernière lutte.</p> : (
        <>
          <p>
            {info.race.running
              ? "Les rouages se dépensent pendant la semaine de trêve. Plus votre école est bien classée, plus les lignes s'allongent : 14 crans pour la première école, 9 pour la deuxième, 5 pour la troisième et 2 pour la quatrième."
              : `Votre école a fini ${state.schoolRank === 1 ? "première" : `à la place ${state.schoolRank}`} : chaque ligne accepte ${state.maxSteps} rouages.`}
            {state.rank && ` Votre classe a fini à la place ${state.rank}.`}
          </p>
          <p className="with-icon"><img src="/skin/race/rouage.png" alt="" /> <span>{plural(state.wheels - spent, "rouage")} à placer</span></p>
          <div className="scroll-x">
            <div className="wheels">
              {LINE_NAMES.map((name, line) => (
                <div key={name} role="group" aria-label={`${name} : ${plural(lines[line], "rouage")}`}>
                  <button className="wheel-move" disabled={lines[line] === 0} onClick={() => move(line, -1)} aria-label={`${name} : retirer un rouage`}><img src="/skin/race/moins.png" alt="" /></button>
                  {STEPS.map((step) => {
                    const reward = state.rewards.find((r) => r.line === line && r.step === step);
                    const on = step < lines[line];
                    return (
                      <span key={step} title={reward?.summary} className={`${on ? "on" : ""}${step >= state.maxSteps && !info.race.running ? " closed" : ""}`}>
                        <img src={`/skin/race/${on ? "cran-dore" : reward ? "palier" : "cran"}.png`} alt="" />
                      </span>
                    );
                  })}
                  <button className="wheel-move" disabled={info.race.running || !can("treasurer") || lines[line] >= state.maxSteps || spent >= state.wheels} onClick={() => move(line, 1)} aria-label={`${name} : ajouter un rouage`}><img src="/skin/race/plus.png" alt="" /></button>
                </div>
              ))}
            </div>
          </div>
          {!info.race.running && (can("treasurer") ? <p><button className="primary" disabled={busy || reached.length === 0} onClick={validate}>Valider ces récompenses</button></p> : <p className="hint">Les trésoriers choisissent les récompenses.</p>)}
          <h2>Récompenses</h2>
          <div className="reward-lines">
            {LINE_NAMES.map((name, line) => (
              <section key={name}>
                <h3>{name}</h3>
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
      <h2>À distribuer</h2>
      <p>Seuls les membres présents depuis le début de la lutte peuvent recevoir ces récompenses.</p>
      <ul className="race-actions">
        {info.prizes.map(({ item, name, quantity, isRecipe }) => (
          <li key={item} className="with-icon">
            {isRecipe ? <img src="/skin/sub_menu_grim.png" alt="" /> : <ItemIcon id={item} label={false} />}
            <div>
              <strong>{name} × {quantity}</strong>
              {can("treasurer") && info.receivers.length > 0 && (
                <form className="actions" onSubmit={award(item)}>
                  <select name="username" aria-label={`Donner : ${name}`}>{info.receivers.map((u) => <option key={u}>{u}</option>)}</select>
                  <button disabled={busy}>Donner</button>
                </form>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

// --- Réputation au coffre ---

export function ReputationGift(props: Props) {
  const { props: race } = useRace(props);
  const allowed = race?.info.state?.objective && race.info.state.reputations;
  if (!race || !allowed || (!allowed.guild && !allowed.school)) return null;
  const give = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    await race.run("chest/reputation", { target: values.get("target"), points: Number(values.get("points")) });
    form.reset();
  };
  return (
    <form className="form" onSubmit={give}>
      <p>Vos savoirs utilisent aussi la réputation. Le coffre contient {formatNumber(props.data.guildReputation)} points de la Guilde et {formatNumber(props.data.schoolReputation)} points de votre école.</p>
      <label>Réputation à donner<select name="target">{allowed.guild && <option value="guild">Guilde</option>}{allowed.school && <option value="school">Votre école</option>}</select></label>
      <label>Points<input name="points" type="number" required min={1} /></label>
      <button disabled={race.busy}>Donner cette réputation</button>
    </form>
  );
}

// --- Classement ---

export function Ranking() {
  const { data, error } = useApi<RaceScores>("/api/race");
  if (!data) return <p role={error ? "alert" : undefined}>{error || "Chargement…"}</p>;
  return (
    <>
      <RaceBanner race={data.race} />
      <h2>Les écoles</h2>
      <ol className="school-scores">{data.schools.map((s) => <li key={s.school} value={s.rank}><strong>{s.name}</strong> <span>{plural(s.points, "point")}</span></li>)}</ol>
      <h2>Les classes</h2>
      {data.classes.length === 0 ? <p>Aucune classe n'a encore accompli d'objectif.</p> : (
        <table className="class-list">
          <thead><tr><th>Rang</th><th>Classe</th><th>École</th><th>Objectifs</th></tr></thead>
          <tbody>{data.classes.map((c) => <tr key={c.id}><td>{c.rank}</td><td><Link href={`/classes/${c.id}`}>{c.name}</Link></td><td>{data.schools.find((s) => s.school === c.school)!.name}</td><td>{c.level}</td></tr>)}</tbody>
        </table>
      )}
    </>
  );
}

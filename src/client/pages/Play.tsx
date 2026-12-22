import { useEffect, useState } from "react";
import { api, messageOf, type Me, type Play } from "../api.ts";
import { formatNumber, itemImage, itemInfo, ItemList, plural } from "../items.tsx";
import { GameView } from "../game/GameView.tsx";
import { GoalText } from "../game/goal.tsx";
import { pendingActions } from "../game/sync.ts";
import { justOpened, Link, navigate } from "../router.tsx";
import { LevelUp } from "./LevelUp.tsx";
import { ReputationGains } from "../schools.tsx";

export function PlayPage({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  // undefined : on ne sait pas encore si une partie est en cours
  const [play, setPlay] = useState<Play | null | undefined>();
  const [result, setResult] = useState<Play | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    setError("");
    try {
      setPlay(await api<Play>("POST", "/api/plays"));
      setResult(null);
      await refresh();
    } catch (e) {
      setError(messageOf(e));
      setPlay(null);
    } finally {
      setBusy(false);
    }
  };

  /** Reprend la partie en cours. Sinon, `opening` en commence une aussitôt : recharger la page ne doit pas coûter un pyram. */
  const load = async (opening: boolean, isActive = () => true) => {
    setError("");
    try {
      await pendingActions(); // sinon la partie reprendrait sans les derniers coups
      const { activePlay, gradeUp } = await api<Me>("GET", "/api/me");
      if (!isActive()) return;
      if (activePlay) return setPlay(activePlay);
      if (opening && !gradeUp) return await start();
      await refresh();
      if (isActive()) setPlay(null);
    } catch (e) {
      if (isActive()) setError(messageOf(e));
    }
  };
  useEffect(() => {
    let active = true;
    void load(justOpened(), () => active);
    return () => { active = false; };
  }, []);

  // Sans partie, ni résultat, ni niveau à passer, il n'y a rien à montrer ici.
  const isDone = play === null && !result && !me.gradeUp && !error;
  useEffect(() => {
    if (isDone) navigate("/", { replace: true });
  }, [isDone]);

  if (play) {
    return (
      <GameView
        key={play.id}
        play={play}
        onFinished={(finished) => { setResult(finished); setPlay(null); void refresh(); }}
        onAbandoned={() => { setPlay(null); void refresh(); }}
      />
    );
  }

  if (play === undefined) {
    if (!error) return <p className="loading">Chargement…</p>;
    return <p role="alert" className="error loading">{error} <button className="link" onClick={() => load(false)}>Réessayer</button></p>;
  }

  if (me.gradeUp && !result) return <LevelUp grade={me.grade + 1} up={me.gradeUp} refresh={refresh} />;

  if (!result) {
    return (
      <section className="lobby">
        {error && <><p role="alert" className="error">{error}</p><Link href="/" className="primary">Retour</Link></>}
      </section>
    );
  }
  const best = `Elt(${result.config.chain[result.level! - 1]})`;
  return (
    <section className="lobby">
      <h1>{formatNumber(result.score!)} points</h1>
      <img className="trophy" src={itemImage(best)} alt="" />
      <p>
        Votre meilleur élément débloqué : <strong>{itemInfo(best).name}</strong>. Le score est enregistré sur{" "}
        <Link href={`/joueur/${me.username}`}>votre profil</Link>.
      </p>
      {result.questReport && <QuestResult report={result.questReport} />}
      {result.gains && (
        <div className="gains">
          <h2>Votre récolte</h2>
          <p>{result.gains.xp > 0 && `${plural(result.gains.xp, "point")} d'expérience et `}{formatNumber(result.gains.gold)} kubors</p>
          <ItemList items={result.gains.items} />
          {result.goldScore !== null && (
            <p>{result.gains.golden
              ? `Aurification réussie : ${formatNumber(result.gains.golden.gold)} kubors et ${plural(Object.values(result.gains.golden.items).reduce((a, b) => a + b, 0), "élément")} en plus, déjà comptés ici.`
              : `Aurification manquée : il fallait ${formatNumber(result.goldScore)} points.`}</p>
          )}
          {result.isCup && <p>Ce score compte pour la <Link href="/journal">Coupe des écoles</Link>.</p>}
          <ReputationGains gains={result.gains.reputation} />
        </div>
      )}
      {me.questGoal && !me.playBlocked && <GoalText title={me.questGoal.title} goal={me.questGoal.goal} />}
      {me.gradeUp ? (
        <button className="primary" onClick={() => setResult(null)}>Vous passez niveau {me.grade + 1} !</button>
      ) : (
        <p>
          {me.gradeName}, niveau {me.grade}
          {me.xpNeeded !== null && <>. <progress value={me.xp} max={me.xpNeeded} aria-label="Expérience" /> {me.xp} / {me.xpNeeded}</>}
        </p>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      {me.playBlocked ? (
        <>
          <p>{me.playBlocked}</p>
          <Link href="/" className="primary">Explorer ce lieu</Link>
        </>
      ) : (
        <button className="primary" onClick={start} disabled={busy || me.tokens < 1}>
          Rejouer (1 pyram)
        </button>
      )}
      {!me.playBlocked && <p><Link href="/">Explorer ce lieu ou en changer</Link></p>}
      <p className="hint">
        {me.tokens > 0
          ? `Il vous reste ${plural(me.tokens, "pyram")}.`
          : `Vous n'avez plus de pyram. Votre réserve remontera à ${me.dailyTokens} demain.`}
      </p>
    </section>
  );
}

function QuestResult({ report }: { report: NonNullable<Play["questReport"]> }) {
  const collected = Object.keys(report.items).length > 0;
  return (
    <div className="gains">
      <h2>{report.done ? "Objectif de la quête atteint !" : "Objectif de la quête non atteint"}</h2>
      {collected && <><p>Compté pour « {report.quest} » :</p><ItemList items={report.items} /></>}
      {!report.done && !collected && <p>Cette partie n'a rien apporté à « {report.quest} ». Vous pouvez réessayer.</p>}
    </div>
  );
}

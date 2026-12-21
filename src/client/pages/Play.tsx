import { useEffect, useState } from "react";
import { api, messageOf, type Me, type Play } from "../api.ts";
import { formatNumber, itemImage, itemInfo, ItemList, plural } from "../items.tsx";
import { GameView } from "../game/GameView.tsx";
import { pendingActions } from "../game/sync.ts";
import { Link } from "../router.tsx";
import { ReputationGains } from "../schools.tsx";

export function PlayPage({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  // undefined : on ne sait pas encore si une partie est en cours
  const [play, setPlay] = useState<Play | null | undefined>();
  const [result, setResult] = useState<Play | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async (isActive = () => true) => {
    setError("");
    try {
      await pendingActions(); // sinon la partie reprendrait sans les derniers coups
      const { activePlay } = await api<Me>("GET", "/api/me");
      if (isActive()) setPlay(activePlay);
    } catch (e) {
      if (isActive()) setError(messageOf(e));
    }
  };
  useEffect(() => {
    let active = true;
    void load(() => active);
    return () => { active = false; };
  }, []);

  const start = async () => {
    setBusy(true);
    setError("");
    try {
      setPlay(await api<Play>("POST", "/api/plays"));
      setResult(null);
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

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
    return <p role="alert" className="error loading">{error} <button className="link" onClick={() => load()}>Réessayer</button></p>;
  }

  const best = result && `Elt(${result.config.chain[result.level! - 1]})`;
  return (
    <section className="lobby panel">
      {result && best ? (
        <>
          <h1>{formatNumber(result.score!)} points</h1>
          <img className="trophy" src={itemImage(best)} alt="" />
          <p>
            Votre meilleur élément débloqué : <strong>{itemInfo(best).name}</strong>. Le score est enregistré sur{" "}
            <Link href={`/joueur/${me.username}`}>votre profil</Link>.
          </p>
          {result.gains && (
            <div className="gains">
              <h2>Votre récolte</h2>
              <p>{result.gains.xp > 0 && `${plural(result.gains.xp, "point")} d'expérience et `}{formatNumber(result.gains.gold)} kubors</p>
              <ItemList items={result.gains.items} />
              <ReputationGains gains={result.gains.reputation} />
            </div>
          )}
        </>
      ) : (
        <>
          <h1>{me.place}</h1>
          <p>Réunissez trois éléments identiques pour en créer un plus rare. La partie se termine quand un élément reste au-dessus de la ligne blanche.</p>
        </>
      )}
      {me.gradeChoice ? (
        <GradeChoice me={me} refresh={refresh} />
      ) : (
        <p>
          {me.gradeName}, niveau {me.grade}
          {me.xpNeeded !== null && <>. <progress value={me.xp} max={me.xpNeeded} aria-label="Expérience" /> {me.xp} / {me.xpNeeded}</>}
        </p>
      )}
      {!me.school && <p className="hint">Sans école, vous ne gagnez pas d'expérience. <Link href="/royaume">Choisissez-en une dans le royaume</Link>.</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {me.playBlocked ? (
        <p>{me.playBlocked}</p>
      ) : (
        <button className="primary" onClick={start} disabled={busy || me.tokens < 1}>
          {result ? "Rejouer" : "Jouer"} (1 pyram)
        </button>
      )}
      <p><Link href="/royaume">Changer de lieu</Link></p>
      <p className="hint">
        {me.tokens > 0
          ? `Il vous reste ${plural(me.tokens, "pyram")}.`
          : `Vous n'avez plus de pyram. Votre réserve remontera à ${me.dailyTokens} demain.`}
      </p>
    </section>
  );
}

function GradeChoice({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const choose = async (recipe: string | null) => {
    setBusy(true);
    try {
      await api("POST", "/api/grade", { recipe });
      setError("");
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };
  const choice = me.gradeChoice!;
  return (
    <div className="grade-choice">
      <h2>Vous passez au niveau {me.grade + 1}</h2>
      <p>{choice.length ? "Choisissez une recette à ajouter à votre grimoire." : "Vous possédez déjà toutes les recettes de la Guilde."}</p>
      {choice.map((r) => (
        <button key={r.id} disabled={busy} onClick={() => choose(r.id)}>
          <strong>{r.name}</strong> <small>{r.category}</small>
          <span>{r.description}</span>
        </button>
      ))}
      {choice.length === 0 && <button disabled={busy} onClick={() => choose(null)}>Continuer</button>}
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  );
}

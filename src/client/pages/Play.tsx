import { useEffect, useState } from "react";
import { api, messageOf, type Me, type Play } from "../api.ts";
import { elementImage, elementName, formatNumber } from "../elements.ts";
import { GameView } from "../game/GameView.tsx";
import { pendingDrops } from "../game/sync.ts";
import { Link } from "../router.tsx";

export function PlayPage({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  // undefined : on ne sait pas encore si une partie est en cours
  const [play, setPlay] = useState<Play | null | undefined>();
  const [result, setResult] = useState<Play | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async (isActive = () => true) => {
    setError("");
    try {
      await pendingDrops(); // sinon la partie reprendrait sans les derniers coups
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

  const best = result && result.config.chain[result.level! - 1];
  return (
    <section className="lobby panel">
      {result && best !== null ? (
        <>
          <h1>{formatNumber(result.score!)} points</h1>
          <img className="trophy" src={elementImage(best)} alt="" />
          <p>
            Votre meilleur élément débloqué : <strong>{elementName(best)}</strong>. Le score est enregistré sur{" "}
            <Link href={`/joueur/${me.username}`}>votre profil</Link>.
          </p>
        </>
      ) : (
        <>
          <h1>{me.place}</h1>
          <p>Réunissez trois éléments identiques pour en créer un plus rare. La partie se termine quand un élément reste au-dessus de la ligne blanche.</p>
        </>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      <button className="primary" onClick={start} disabled={busy || me.tokens < 1}>
        {result ? "Rejouer" : "Jouer"} (1 pyram)
      </button>
      <p className="hint">
        {me.tokens > 0
          ? `Il vous reste ${me.tokens} pyram${me.tokens > 1 ? "s" : ""}.`
          : `Vous n'avez plus de pyram. Votre réserve remontera à ${me.dailyTokens} demain.`}
      </p>
    </section>
  );
}

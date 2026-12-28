import { useEffect, useState } from "react";
import { api, messageOf } from "../api.ts";
import type { Me, Play } from "../../contract.ts";
import { GameView } from "../game/GameView.tsx";
import { pendingActions } from "../game/sync.ts";
import { justOpened, Link, navigate } from "../router.tsx";
import { LevelUp } from "./LevelUp.tsx";
import { Result } from "./Result.tsx";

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
  return <Result play={result} me={me} busy={busy} error={error} replay={start} levelUp={() => setResult(null)} />;
}

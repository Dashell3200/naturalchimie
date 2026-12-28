import { useEffect, useState } from "react";
import { api, messageOf } from "../core/api.ts";
import { t } from "../core/i18n.tsx";
import type { Me, Play } from "../core/answers.ts";
import { GameView } from "../game/GameView.tsx";
import { pendingActions } from "../game/sync.ts";
import { Failure, useAction } from "../core/requests.tsx";
import { justOpened, Link, navigate } from "../core/router.tsx";
import { LevelUp } from "./LevelUp.tsx";
import { Result } from "./Result.tsx";

export function PlayPage({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  // undefined: we do not know yet whether a play is in progress
  const [play, setPlay] = useState<Play | null | undefined>();
  const [result, setResult] = useState<Play | null>(null);
  const { run, busy, error, setError } = useAction();

  const start = async () => {
    const started = await run(async () => {
      setPlay(await api<Play>("POST", "/api/plays"));
      setResult(null);
      await refresh();
    });
    if (!started) setPlay(null);
  };

  /** Resumes the current play. Otherwise, `opening` starts one right away: reloading the page must not cost a pyram. */
  const load = async (opening: boolean, isActive = () => true) => {
    setError("");
    try {
      await pendingActions(); // otherwise the play would resume without the latest moves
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

  // With no play, result, or level to pass, there is nothing to show here.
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
    if (!error) return <p className="loading">{t("common.loading")}</p>;
    return <p role="alert" className="error loading">{error} <button className="link" onClick={() => load(false)}>{t("common.retry")}</button></p>;
  }

  if (me.gradeUp && !result) return <LevelUp grade={me.grade + 1} up={me.gradeUp} refresh={refresh} />;

  if (!result) {
    return (
      <section className="lobby">
        {error && <><Failure text={error} /><Link href="/" className="primary">{t("common.back")}</Link></>}
      </section>
    );
  }
  return <Result play={result} me={me} busy={busy} error={error} replay={start} levelUp={() => setResult(null)} />;
}

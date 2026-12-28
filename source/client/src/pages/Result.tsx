import type { Me, Play } from "../core/answers.ts";
import { ScoreDigits, Won, WonItems } from "../components/Digits.tsx";
import { t, T } from "../core/i18n.tsx";
import { Failure } from "../core/requests.tsx";
import { navigate } from "../core/router.tsx";
import { ReputationGains } from "../components/schools.tsx";

/** Rewards of a play, on the original wooden panel. */
export function Result({ play, me, busy, error, replay, levelUp }: { play: Play; me: Me; busy: boolean; error: string; replay: () => void; levelUp: () => void }) {
  const { gains, questReport: report, goldScore } = play;
  const collected = report && Object.keys(report.items).length > 0;
  return (
    <section className="quest-board quest-won" aria-label={t("game.result")}>
      <div className="quest-panel">
        <h2 className="final-score"><T id="game.finalScore" values={{ score: <ScoreDigits value={play.score!} /> }} /></h2>
        {report && (
          <p className="about">
            {t(report.done ? "game.questReached" : collected ? "game.questProgress" : "game.questMissed", { quest: report.quest })}
          </p>
        )}
        {gains && (
          <>
            <h3>{t("common.rewards")}</h3>
            <dl>
              {gains.xp > 0 && <><dt>{t("common.experienceLabel")}</dt><dd><Won kind="xp" value={gains.xp} /></dd></>}
              <dt>{t("game.kuborsWon")}</dt>
              <dd>
                <Won kind="kubor" value={gains.gold} />
                {goldScore !== null && <span>{gains.golden ? t("game.goldenWon") : t("game.goldenMissed", { score: goldScore })}</span>}
              </dd>
              {Object.keys(gains.items).length > 0 && <><dt>{t("game.elements")}</dt><dd><WonItems items={gains.items} /></dd></>}
              {collected && <><dt>{t("game.forQuest")}</dt><dd><WonItems items={report.items} /></dd></>}
              <ReputationGains gains={gains.standing ?? []} />
            </dl>
          </>
        )}
        {play.isCup && <p className="about">{t("game.countsForCup")}</p>}
        {me.playBlocked && <p className="about">{me.playBlocked}</p>}
        <Failure text={error} />
        <p className="board-links">
          <button className="arrow-back" onClick={() => navigate("/")}>{t("common.back")}</button>
          {me.gradeUp ? <button className="arrow-next" onClick={levelUp}>{t("game.levelUp", { level: me.grade + 1 })}</button>
            : !me.playBlocked && <button className="arrow-next" onClick={replay} disabled={busy || me.tokens < 1} title={t("game.pyramsLeft", { count: me.tokens })}>{t("game.replay")}</button>}
        </p>
      </div>
    </section>
  );
}

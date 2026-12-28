import type { Me, Play } from "../../contract.ts";
import { ScoreDigits, Won, WonItems } from "../Digits.tsx";
import { formatNumber, plural } from "../items.tsx";
import { Failure } from "../requests.tsx";
import { navigate } from "../router.tsx";
import { ReputationGains } from "../schools.tsx";

/** Récompenses d'une partie, sur le panneau de bois d'origine. */
export function Result({ play, me, busy, error, replay, levelUp }: { play: Play; me: Me; busy: boolean; error: string; replay: () => void; levelUp: () => void }) {
  const { gains, questReport: report, goldScore } = play;
  const collected = report && Object.keys(report.items).length > 0;
  return (
    <section className="quest-board quest-won" aria-label="Résultat de la partie">
      <div className="quest-panel">
        <h2 className="final-score">Votre score :{" "}<ScoreDigits value={play.score!} /></h2>
        {report && (
          <p className="about">
            {report.done ? `Objectif atteint pour la quête « ${report.quest} » !`
              : collected ? `Cette partie fait avancer la quête « ${report.quest} ».`
              : `Objectif non atteint pour la quête « ${report.quest} ».`}
          </p>
        )}
        {gains && (
          <>
            <h3>Récompenses</h3>
            <dl>
              {gains.xp > 0 && <><dt>Expérience :</dt><dd><Won kind="xp" value={gains.xp} /></dd></>}
              <dt>Kubors gagnés :</dt>
              <dd>
                <Won kind="kubor" value={gains.gold} />
                {goldScore !== null && <span>{gains.golden ? "(aurification réussie)" : `(aurification manquée, il fallait ${formatNumber(goldScore)} points)`}</span>}
              </dd>
              {Object.keys(gains.items).length > 0 && <><dt>Eléments :</dt><dd><WonItems items={gains.items} /></dd></>}
              {collected && <><dt>Pour la quête :</dt><dd><WonItems items={report.items} /></dd></>}
              <ReputationGains gains={gains.standing ?? []} />
            </dl>
          </>
        )}
        {play.isCup && <p className="about">Ce score compte pour la Coupe des écoles.</p>}
        {me.playBlocked && <p className="about">{me.playBlocked}</p>}
        <Failure text={error} />
        <p className="board-links">
          <button className="arrow-back" onClick={() => navigate("/")}>Retour</button>
          {me.gradeUp ? <button className="arrow-next" onClick={levelUp}>Passer au niveau {me.grade + 1}</button>
            : !me.playBlocked && <button className="arrow-next" onClick={replay} disabled={busy || me.tokens < 1} title={`Il vous reste ${plural(me.tokens, "pyram")}`}>Rejouer (1 pyram)</button>}
        </p>
      </div>
    </section>
  );
}

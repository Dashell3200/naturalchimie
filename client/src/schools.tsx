import type { Reputation, ReputationGain } from "@naturalchimie/common/contract.ts";
import { t } from "./i18n.tsx";

const BAR_WIDTH = 148;
const BAR_LEFT = 30;
/** Rank from which the gauge turns green. */
const FRIENDLY_RANK = 3;

/** Original reputation gauge: school, rank and progress towards the next rank. */
export function ReputationBar({ school, name, rank, rankName, percent, hint = true }: Pick<Reputation, "name" | "rank" | "rankName" | "percent"> & { school: string; hint?: boolean }) {
  const width = Math.round((BAR_WIDTH * percent) / 100);
  const tone = rank < 0 ? "low" : rank < FRIENDLY_RANK ? "medium" : "high";
  return (
    <span className="reputation-bar" title={hint ? name : undefined}>
      <img src={`/smileys/${school}.gif`} alt={name} />
      <span>{rankName}</span> <small>{t("common.percent", { percent })}</small>
      <i className={tone} style={{ width }} />
      <i className="mark" style={{ left: BAR_LEFT + Math.min(width, BAR_WIDTH - 2) }} />
    </span>
  );
}

/** Reputation gained or lost, one line per school, in a list of rewards. */
export const ReputationGains = ({ gains }: { gains: ReputationGain[] }) => gains.map((r) => (
  <div key={r.school}>
    <dt>{t("common.reputationLabel")}</dt>
    <dd><ReputationBar {...r} /> <b>{r.gained > 0 && "+"}{r.gained}</b></dd>
  </div>
));

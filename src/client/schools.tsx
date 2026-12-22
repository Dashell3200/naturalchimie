import type { Reputation, ReputationGain } from "./api.ts";
import { formatNumber } from "./items.tsx";

const BAR_WIDTH = 148;
const BAR_LEFT = 30;
/** Rang à partir duquel la jauge devient verte. */
const FRIENDLY_RANK = 3;

/** Jauge de réputation d'origine : école, rang et chemin parcouru vers le rang suivant. */
export function ReputationBar({ school, name, rank, rankName, percent, points, next }: Pick<Reputation, "name" | "rank" | "rankName" | "percent"> & Partial<Reputation> & { school: string }) {
  const width = Math.round((BAR_WIDTH * percent) / 100);
  const tone = rank < 0 ? "low" : rank < FRIENDLY_RANK ? "medium" : "high";
  return (
    <span className="reputation-bar" title={`${name}${points === undefined ? "" : ` : ${formatNumber(points)}${next ? ` / ${formatNumber(next)}` : ""} points de réputation`}`}>
      <img src={`/smileys/${school}.gif`} alt={name} />
      <span>{rankName}</span> <small>{percent}&nbsp;%</small>
      <i className={tone} style={{ width }} />
      <i className="mark" style={{ left: BAR_LEFT + Math.min(width, BAR_WIDTH - 2) }} />
    </span>
  );
}

/** Réputation gagnée ou perdue, une ligne par école, dans une liste de récompenses. */
export const ReputationGains = ({ gains }: { gains: ReputationGain[] }) => gains.map((r) => (
  <div key={r.school}>
    <dt>Réputation :</dt>
    <dd><ReputationBar {...r} /> <b>{r.gained > 0 && "+"}{r.gained}</b></dd>
  </div>
));

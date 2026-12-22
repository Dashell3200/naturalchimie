import type { Reputation } from "./api.ts";
import { ofSchool, type School } from "../schoolNames.ts";
import { formatNumber } from "./items.tsx";

const signed = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);

/** « Réputation : +4 auprès d'Audepint » après une partie. */
export function ReputationGains({ gains }: { gains: Record<string, number> }) {
  const parts = Object.entries(gains).map(([school, points]) => `${signed(points)} auprès ${ofSchool(school as School)}`);
  return parts.length ? <p>Réputation : {parts.join(", ")}</p> : null;
}

export function ReputationTable({ reputations }: { reputations: Reputation[] }) {
  return (
    <dl className="ranks">
      {reputations.map((r) => (
        <div key={r.id}>
          <dt><span className={`school-mark school-${r.id}`} aria-hidden="true" /> {r.name}</dt>
          <dd>{r.rankName} <small>{formatNumber(r.points)}{r.next !== null && ` / ${formatNumber(r.next)}`}</small></dd>
        </div>
      ))}
    </dl>
  );
}

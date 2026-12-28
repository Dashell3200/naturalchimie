import { useState } from "react";
import type { School } from "../schoolNames.ts";
import type { News } from "../contract.ts";
import { formatNumber } from "./items.tsx";

/** Le graphique de schoolCup.swf : les points des quatre écoles, jour après jour. Mesures et couleurs de SchoolCup.hx. */
const START = { x: 50, y: 155 };
const HEIGHT = 110;
const DAY_WIDTH = 32;
/** Un jour avec des points se dessine au moins à cette hauteur. */
const FLOOR = 10;
const COLORS: Partial<Record<School, string>> = { gm: "#84ab27", ap: "#c8e0ea", sk: "#cf381a", jz: "#801ac4" };
const DAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

export function CupGraph({ cup }: { cup: News["cup"] }) {
  const [shown, setShown] = useState(0);
  const { trophies, days } = cup;
  const curves = days[shown];
  const scores = curves.flatMap((c) => c.points).filter((n) => n > 0);
  const min = Math.min(...scores);
  const spread = (Math.max(...scores) - min) * 1.2 || 1;
  const nameOf = (school: School) => trophies[shown].schools.find((s) => s.school === school)!.name;
  const heightOf = (points: number) => (points ? START.y - FLOOR - ((points - min) * HEIGHT) / spread : START.y);
  return (
    <figure className="cup-graph">
      <div className="cup-tabs">{trophies.map((t, i) => <button key={t.id} aria-pressed={i === shown} onClick={() => setShown(i)}>{t.name}</button>)}</div>
      <figcaption>{trophies[shown].rule}</figcaption>
      <svg viewBox="0 0 301 170.5" role="img" aria-label={`${trophies[shown].name} : ${curves.map((c) => `${nameOf(c.school)}, ${formatNumber(c.points.at(-1)!)} points`).join(" ; ")}`}>
        <image href="/cup/graph.webp" width="301" height="170.5" />
        {curves.map(({ school, points }) => (
          <g key={school} stroke={COLORS[school]} fill={COLORS[school]}>
            <path fill="none" strokeWidth="2" d={`M${START.x} ${START.y}${points.map((n, i) => ` L${START.x + (i + 1) * DAY_WIDTH} ${heightOf(n)}`).join("")}`} />
            {points.map((n, i) => (
              <circle key={i} cx={START.x + (i + 1) * DAY_WIDTH} cy={heightOf(n)} r="3" stroke="none"><title>{`${nameOf(school)}, ${DAYS[i]} : ${formatNumber(n)} points`}</title></circle>
            ))}
          </g>
        ))}
      </svg>
      <p className="cup-key">{curves.map((c) => <span key={c.school}><i style={{ background: COLORS[c.school] }} /> {nameOf(c.school)}</span>)}</p>
    </figure>
  );
}

import { useState } from "react";
import type { School } from "@naturalchimie/common/schoolNames.ts";
import type { News } from "@naturalchimie/common/contract.ts";
import { weekdayName } from "./dates.ts";
import { t } from "./i18n.tsx";

/** The schoolCup.swf graph: the four schools' points, day after day. Measurements and colours from SchoolCup.hx. */
const START = { x: 50, y: 155 };
const HEIGHT = 110;
const DAY_WIDTH = 32;
/** A day with points is drawn at least this high. */
const FLOOR = 10;
const COLORS: Partial<Record<School, string>> = { gm: "#84ab27", ap: "#c8e0ea", sk: "#cf381a", jz: "#801ac4" };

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
      <div className="cup-tabs">{trophies.map((trophy, i) => <button key={trophy.id} aria-pressed={i === shown} onClick={() => setShown(i)}>{trophy.name}</button>)}</div>
      <figcaption>{trophies[shown].rule}</figcaption>
      <svg viewBox="0 0 301 170.5" role="img" aria-label={t("classes.labelled", { name: trophies[shown].name, value: curves.map((c) => t("classes.cupScore", { school: nameOf(c.school), points: c.points.at(-1)! })).join(t("classes.listSeparator")) })}>
        <image href="/cup/graph.webp" width="301" height="170.5" />
        {curves.map(({ school, points }) => (
          <g key={school} stroke={COLORS[school]} fill={COLORS[school]}>
            <path fill="none" strokeWidth="2" d={`M${START.x} ${START.y}${points.map((n, i) => ` L${START.x + (i + 1) * DAY_WIDTH} ${heightOf(n)}`).join("")}`} />
            {points.map((n, i) => (
              <circle key={i} cx={START.x + (i + 1) * DAY_WIDTH} cy={heightOf(n)} r="3" stroke="none"><title>{t("classes.cupDayScore", { school: nameOf(school), day: weekdayName(i), points: n })}</title></circle>
            ))}
          </g>
        ))}
      </svg>
      <p className="cup-key">{curves.map((c) => <span key={c.school}><i style={{ background: COLORS[c.school] }} /> {nameOf(c.school)}</span>)}</p>
    </figure>
  );
}

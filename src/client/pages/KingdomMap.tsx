import { useState } from "react";
import type { Kingdom, MapPlace } from "../api.ts";

const WIDTH = 1500;
const HEIGHT = 860;
const NEAR_WIDTH = 500;
const NEAR_HEIGHT = 340;
const LETTER = 9; // largeur moyenne d'une lettre du nom d'un lieu
const clamp = (n: number, max: number) => Math.min(Math.max(n, 0), max);

/** Place le nom au-dessus, au-dessous ou à côté du lieu, là où il cache le moins de points. */
function labelPosition(place: MapPlace, all: MapPlace[], size: number): [number, number] {
  const [x, y] = place.position;
  const half = (place.name.length * LETTER * size) / 2;
  const options: [number, number][] = [[x, y + 32 * size], [x, y - 20 * size], [x + half + 22 * size, y + 5 * size], [x - half - 22 * size, y + 5 * size]];
  const hidden = ([labelX, labelY]: [number, number]) =>
    all.filter((p) => p !== place && Math.abs(p.position[0] - labelX) < half + 10 && Math.abs(p.position[1] - labelY + 5 * size) < 18 * size).length;
  return options.reduce((best, option) => (hidden(option) < hidden(best) ? option : best));
}

/** Carte dessinée d'après les positions de l'archive : on touche un lieu voisin pour s'y rendre. */
export function KingdomMap({ kingdom, busy, onMove }: { kingdom: Kingdom; busy: boolean; onMove: (to: string) => void }) {
  const [whole, setWhole] = useState(false);
  const byId = new Map(kingdom.map.map((p) => [p.id, p]));
  const here = byId.get(kingdom.place.id);
  if (!here) return null;
  const [x, y] = here.position;
  const view = whole
    ? `0 0 ${WIDTH} ${HEIGHT}`
    : `${clamp(x - NEAR_WIDTH / 2, WIDTH - NEAR_WIDTH)} ${clamp(y - NEAR_HEIGHT / 2, HEIGHT - NEAR_HEIGHT)} ${NEAR_WIDTH} ${NEAR_HEIGHT}`;
  const links = kingdom.map.flatMap((from) =>
    from.links.filter((to) => from.id < to).flatMap((to) => {
      const target = byId.get(to);
      return target ? [[from, target] as const] : [];
    }),
  );
  const size = whole ? 2 : 1;

  const node = (p: MapPlace) => {
    const move = kingdom.moves.find((m) => m.id === p.id);
    const current = p.id === here.id;
    const canGo = move && !move.blocked && !busy;
    return (
      <g
        key={p.id}
        transform={`translate(${p.position[0]} ${p.position[1]})`}
        className={`place school-${p.school}${p.closed ? " closed" : ""}${current ? " current" : ""}${move ? " near" : ""}`}
        onClick={canGo ? () => onMove(p.id) : undefined}
      >
        <title>{p.name}{p.closed ? " (fermé pour vous)" : ""}</title>
        {move && <circle className="touch" r={26} />}
        {current && <circle className="halo" r={16 * size} />}
        <circle className="dot" r={(current || move ? 9 : 6) * size} />
      </g>
    );
  };

  return (
    <div className="map">
      {/* La liste des chemins, juste à côté, donne les mêmes déplacements au clavier. */}
      <svg viewBox={view} role="img" aria-label={`Carte du royaume. Vous êtes ici : ${here.name}`}>
        {links.map(([a, b]) => (
          <line key={`${a.id} ${b.id}`} x1={a.position[0]} y1={a.position[1]} x2={b.position[0]} y2={b.position[1]} strokeWidth={2 * size} />
        ))}
        {kingdom.map.filter((p) => p !== here).map(node)}
        {node(here)}
        {(whole ? [here] : kingdom.map.filter((p) => p === here || kingdom.moves.some((m) => m.id === p.id))).map((p) => {
          const [labelX, labelY] = labelPosition(p, kingdom.map, size);
          return <text key={p.id} x={labelX} y={labelY} className={whole ? "whole" : undefined}>{p.name}</text>;
        })}
      </svg>
      <button className="link" onClick={() => setWhole(!whole)}>{whole ? "Voir les alentours" : "Voir tout le royaume"}</button>
    </div>
  );
}

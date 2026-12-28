import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { avatarUrl } from "@naturalchimie/common/avatarParts.ts";
import shapes from "../../data/mapShapes.json" with { type: "json" };
import type { Kingdom, MapPlace, Way } from "../core/answers.ts";
import { hourOf } from "../core/dates.ts";
import { t } from "../core/i18n.tsx";
import { ItemIcon, RareElements } from "../components/items.tsx";
import { Link } from "../core/router.tsx";

/** Size of the world in the archive. The original image is a quarter larger. */
const WIDTH = 1500;
const HEIGHT = 900;
const SCALE = 1.25;
/** Room reserved for a place's bubble, in pixels. */
const TIP_WIDTH = 190;
const TIP_HEIGHT = 104;
type Point = [number, number];

const outlines: Record<string, string> = shapes.places;
/** Rectangle surrounding a place: paths stop at its edge. */
const boxes = new Map(Object.entries(outlines).map(([id, d]) => {
  const n = d.match(/-?[\d.]+/g)!.map(Number);
  const [xs, ys] = [0, 1].map((side) => n.filter((_, i) => i % 2 === side));
  return [id, [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]];
}));

/** Removes from the path what passes under the place where it starts. */
function leave(road: Point[], { id, position: [x, y] }: MapPlace): Point[] {
  const [left, top, right, bottom] = boxes.get(id)!;
  const isInside = ([a, b]: Point) => a >= x + left && a <= x + right && b >= y + top && b <= y + bottom;
  const first = road.findIndex((p) => !isInside(p));
  if (first < 1) return first < 0 ? [] : road;
  let [inside, outside] = [road[first - 1], road[first]];
  for (let i = 0; i < 8; i++) {
    const middle: Point = [(inside[0] + outside[0]) / 2, (inside[1] + outside[1]) / 2];
    if (isInside(middle)) inside = middle;
    else outside = middle;
  }
  return [outside, ...road.slice(first)];
}

/** Stones laid every 12 pixels on the path of the hovered place. */
const GAP = 12 / SCALE;
function stonesOn(road: Point[]) {
  return road.slice(1).flatMap((to, i) => {
    const from = road[i];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const count = Math.max(1, Math.round(length / GAP));
    const angle = (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI + 90;
    return Array.from({ length: count }, (_, n) => ({ x: from[0] + ((to[0] - from[0]) * n) / count, y: from[1] + ((to[1] - from[1]) * n) / count, angle, stone: n % shapes.stones.length }));
  });
}


type Props = {
  kingdom: Kingdom; avatar: string; busy: boolean;
  onMove: (to: string, drink: boolean) => void; onVisit: (dialog: string) => void; onTeleport: (teleporter: string) => void; onClose: () => void;
};

/** World map, rebuilt from the code and drawings of map.swf: each accessible place is surrounded by light. */
export function KingdomMap({ kingdom, avatar, busy, onMove, onVisit, onTeleport, onClose }: Props) {
  const [shown, setShown] = useState<string | null>(null);
  const [tired, setTired] = useState<Way | null>(null);
  const world = useRef<HTMLDivElement>(null);
  const push = useRef<Point>([0, 0]);
  /** Mouse, in map pixels. null with keyboard and finger: the bubble then sits near the place. */
  const [mouse, setMouse] = useState<Point | null>(null);
  const byId = new Map(kingdom.map.map((p) => [p.id, p]));
  const ways = new Map(kingdom.ways.map((w) => [w.id, w]));
  const here = byId.get(kingdom.place.id);
  const range = Math.max(kingdom.maxEnergy, kingdom.energy);

  useLayoutEffect(() => {
    if (!here || !world.current) return;
    const { clientWidth, clientHeight } = world.current;
    world.current.scrollTo(here.position[0] * SCALE - clientWidth / 2, here.position[1] * SCALE - clientHeight / 2);
  }, [here?.id]);
  // The map scrolls when the mouse approaches an edge.
  useEffect(() => {
    const timer = setInterval(() => {
      if (push.current[0] || push.current[1]) world.current?.scrollBy(...push.current);
    }, 1000 / 32);
    return () => clearInterval(timer);
  }, []);
  if (!here) return null;

  /** Steps of a journey, from arrival to departure. */
  const stagesTo = (id: string): Way[] => {
    const stages: Way[] = [];
    for (let way = ways.get(id); way; way = ways.get(way.from)) stages.push(way);
    return stages;
  };
  const roadOf = (way: Way): Point[] => {
    const [from, to] = [byId.get(way.from)!, byId.get(way.id)!];
    return leave(leave(way.road ?? [from.position, to.position], from).reverse(), to).reverse();
  };
  const { quest } = kingdom;
  const targets = new Set(quest ? (quest.end ? [quest.end.place?.id] : quest.goals.filter((g) => !g.done).map((g) => g.place?.id)) : []);
  const questWay = new Set([...targets].flatMap((id) => (id ? stagesTo(id).map((w) => w.id) : [])));
  const visible = kingdom.ways.filter((w) => byId.has(w.id) && byId.has(w.from));
  const canReach = (way: Way) => way.visit !== null || (!way.blocked && way.cost <= range);

  const go = (id: string) => {
    const way = ways.get(id);
    if (id === here.id) return onClose();
    if (!way || !canReach(way) || busy) return;
    if (way.visit) onVisit(way.visit);
    else if (way.cost > kingdom.energy) setTired(way);
    else onMove(id, false);
  };

  const describe = (id: string) => {
    const way = ways.get(id);
    const place = byId.get(id)!;
    if (!way) return t("world.placeHere", { place: place.name });
    return t("world.placeDescription", { place: place.name, cost: way.cost, quest: targets.has(id) ? "yes" : "no", blocked: way.blocked ? "yes" : "no", reason: way.blocked || "" });
  };
  const follow = (e: React.PointerEvent<SVGPathElement>) => {
    const map = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    setMouse(e.pointerType === "mouse" ? [e.clientX - map.left, e.clientY - map.top] : null);
  };
  /** Corner of the bubble: to the right of the cursor, or to the left and above when space runs out. */
  const tipCorner = ({ id, position }: MapPlace): Point => {
    const [x, y] = mouse ?? [(position[0] + boxes.get(id)![2]) * SCALE, position[1] * SCALE];
    const { scrollLeft, scrollTop, clientWidth, clientHeight } = world.current!;
    const left = x + 12 + TIP_WIDTH > scrollLeft + clientWidth ? x - 12 - TIP_WIDTH : x + 12;
    const top = y + 8 + TIP_HEIGHT > scrollTop + clientHeight ? y - 8 - TIP_HEIGHT : y + 8;
    return [Math.max(left, scrollLeft), Math.max(top, scrollTop)];
  };
  const drawPlace = (id: string) => {
    const place = byId.get(id)!;
    const way = ways.get(id);
    const [left, top, right, bottom] = boxes.get(id)!;
    return (
      <g key={id} transform={`translate(${place.position})`}>
        <path
          d={outlines[id]} className={`place${way && !canReach(way) ? " far" : ""}${shown === id && way && canReach(way) ? " lit" : ""}`}
          role="button" tabIndex={0} aria-label={describe(id)} aria-disabled={way && !canReach(way) ? true : undefined}
          onPointerEnter={(e) => { setShown(id); follow(e); }} onPointerMove={follow} onPointerLeave={(e) => e.pointerType === "mouse" && setShown(null)} onFocus={(e) => { setShown(id); if (e.currentTarget.matches(":focus-visible")) setMouse(null); }} onBlur={() => setShown(null)}
          // With a finger, the first tap shows the place and the path, the second goes there.
          onPointerDown={(e) => { if (e.pointerType !== "mouse") e.currentTarget.dataset.ready = String(shown === id); }}
          onClick={(e) => { if (e.currentTarget.dataset.ready !== "false") go(id); delete e.currentTarget.dataset.ready; }}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(id); } }}
        />
        {targets.has(id) && <image href="/map/quest.svg" x={left - 14} y={bottom - 30} height={34} />}
        {kingdom.cupPlace === id && <image href="/map/cup.svg" x={right - 6} y={top + (bottom - top) / 2} height={24} />}
      </g>
    );
  };

  const shownWay = shown ? ways.get(shown) : undefined;
  const shownPlace = shown ? byId.get(shown) : undefined;
  const steer = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse") return;
    const box = event.currentTarget.getBoundingClientRect();
    const toward = (at: number, size: number) => (at < 40 ? -9 : at > size - 40 ? 9 : 0);
    push.current = [toward(event.clientX - box.left, box.width), toward(event.clientY - box.top, box.height)];
  };

  return (
    <div className="map" onPointerMove={steer} onPointerLeave={() => (push.current = [0, 0])}>
      <div className="lands" ref={world}>
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={WIDTH * SCALE} height={HEIGHT * SCALE} role="group" aria-label={t("world.mapLabel", { place: here.name })}>
          <image href="/skin/map.jpg" width={WIDTH} height={HEIGHT} />
          <g className="roads">
            {visible.map((w) => (w.road || questWay.has(w.id) || w.cost !== (ways.get(w.from)?.cost ?? 0)) && (
              <polyline key={w.id} points={roadOf(w).join(" ")} className={questWay.has(w.id) ? "quest" : undefined} />
            ))}
          </g>
          {visible.map((w) => drawPlace(w.id))}
          {drawPlace(here.id)}
          <image href={avatarUrl(avatar, "figure")} className="walker" x={here.position[0] - 14.4} y={here.position[1] - 23} width={28.8} height={46} />
          {shownWay && canReach(shownWay) && (
            <g className={shownWay.cost ? "stones" : "stones free"}>
              {stagesTo(shownWay.id).flatMap((w) => stonesOn(roadOf(w)).map(({ x, y, angle, stone }, i) => <path key={`${w.id} ${i}`} d={shapes.stones[stone]} transform={`translate(${x} ${y}) rotate(${angle}) scale(.8)`} />))}
            </g>
          )}
        </svg>
        {shownPlace && (
          <div className="map-tip" style={{ left: tipCorner(shownPlace)[0], top: tipCorner(shownPlace)[1], width: TIP_WIDTH }}>
            <p>
              {shownWay && canReach(shownWay) && !shownWay.visit && <b>{shownWay.cost}</b>}
              {shownPlace.belt && <small>{t("world.magicItems")}</small>}
              {shownPlace.name}
              {shownWay?.blocked && <em>{shownWay.blocked}</em>}
            </p>
            <div aria-label={t("world.rareElementsOfPlace")}>
              <RareElements ids={shownPlace.rareElements} />
            </div>
          </div>
        )}
      </div>

      <p className="region"><img src={`/smileys/${here.school}.gif`} alt="" /> {kingdom.place.region}</p>
      {kingdom.teleporters.length > 0 && (
        <p className="teleporters">
          {kingdom.teleporters.map((teleporter) => (
            <button key={teleporter.id} className="link" title={teleporter.readyAt ? t("world.teleporterReadyAt", { name: teleporter.name, time: hourOf(teleporter.readyAt) }) : teleporter.name} disabled={busy || teleporter.readyAt !== null} onClick={() => onTeleport(teleporter.id)}><img src={`/map/${teleporter.id}.webp`} alt={teleporter.name} /></button>
          ))}
        </p>
      )}

      {tired && (
        <div className="tired" role="dialog" aria-label={t("world.tiredDialog")} onClick={() => setTired(null)}>
          <div onClick={(e) => e.stopPropagation()}>
            <span className="left"><ItemIcon id="Pa" /> × {kingdom.potions}</span>
            <h2>{t(kingdom.potions || !kingdom.canCallChouettex ? "world.tiredTitle" : "world.noMoreVigour")}</h2>
            <p>
              {kingdom.potions > 0 ? <button className="link" autoFocus onClick={() => onMove(tired.id, true)}>{t("world.drinkAndGo", { place: tired.name })}</button>
                : kingdom.canCallChouettex ? <Link href="/boutique/chx">{t("world.callOwlEx")}</Link>
                : t("world.cannotMove")}
            </p>
            <button className="link close" onClick={() => setTired(null)}>{t("common.close")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

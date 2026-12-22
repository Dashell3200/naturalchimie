import type { ReactNode } from "react";
import places from "../data/places.json" with { type: "json" };

/** Décors d'origine, reconstitués depuis des captures. Ailleurs, on montre le lieu sur la carte peinte. */
const SCENES = new Set(["agoraa", "aphall", "chouet", "enfagu", "gmsch", "grenie", "jzlabo", "kirvie", "skmedi", "skshar"]);
const VIEW = { width: 400, height: 240 };

/** La scène d'un dialogue : le lieu, le personnage et sa bulle. */
export function Stage({ place, face, narration = false, children }: { place: string | null; face: string | null; narration?: boolean; children: ReactNode }) {
  const position = places.find((p) => p.id === place)?.position ?? [750, 450];
  const [x, y] = [Math.min(Math.max(position[0] - VIEW.width / 2, 0), 1500 - VIEW.width), Math.min(Math.max(position[1] - VIEW.height / 2, 0), 900 - VIEW.height)];
  return (
    <div className="stage">
      <div className="scene">
        {place && SCENES.has(place) ? (
          <img src={`/scenes/${place}.webp`} alt="" />
        ) : (
          <svg viewBox={`${x} ${y} ${VIEW.width} ${VIEW.height}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true"><image href="/skin/map.jpg" width="1500" height="900" /></svg>
        )}
        {face && <img key={face.split("-")[0]} className="face" src={`/people/${face}.webp`} alt="" />}
      </div>
      <div className={narration ? "bubble narration" : "bubble"}>{children}</div>
    </div>
  );
}

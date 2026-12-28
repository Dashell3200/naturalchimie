import type { ReactNode } from "react";
import places from "@naturalchimie/common/data/places.json" with { type: "json" };

/** Places never opened in the original game: they have no scenery, so they are shown on the map. */
const UNDRAWN = new Set(["apcata", "apgouf", "jzamph", "jzbaba", "gmnama", "gmorac", "skbibl", "skkali", "skhomc", "skbabi", "sksanc"]);
const VIEW = { width: 400, height: 246 };

export const sceneImage = (place: string) => (UNDRAWN.has(place) ? null : `/scenes/${place}.webp`);

/** Piece of scenery shown behind the play, framed as in the original game. */
export function sceneView(place: string) {
  const url = sceneImage(place);
  const [x, y] = places.find((p) => p.id === place)?.game.view ?? [0, 0];
  return url ? { url, offset: [-x, -y] as const } : null;
}

/** Music heard while playing in this place. */
export const placeMusic = (place: string) => places.find((p) => p.id === place)?.game.music ?? "gu1";

/** Scenery of a place, in its wooden frame. */
export function Scene({ place, children }: { place: string | null; children?: ReactNode }) {
  const image = place && sceneImage(place);
  const position = places.find((p) => p.id === place)?.position ?? [750, 450];
  const [x, y] = [Math.min(Math.max(position[0] - VIEW.width / 2, 0), 1500 - VIEW.width), Math.min(Math.max(position[1] - VIEW.height / 2, 0), 900 - VIEW.height)];
  return (
    <div className="scene">
      {image ? (
        <img src={image} alt="" />
      ) : (
        <svg viewBox={`${x} ${y} ${VIEW.width} ${VIEW.height}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true"><image href="/skin/map.jpg" width="1500" height="900" /></svg>
      )}
      {children}
      <img className="wood" src="/skin/illustration_foreground.png" alt="" />
    </div>
  );
}

/** The scene of a dialogue: the place, the character and their speech bubble. */
export function Stage({ place, face, narration = false, children }: { place: string | null; face: string | null; narration?: boolean; children: ReactNode }) {
  return (
    <div className="stage">
      <Scene place={place}>{face && <img key={face.split("-")[0]} className="face" src={`/people/${face}.webp`} alt="" />}</Scene>
      <div className={narration ? "bubble narration" : "bubble"}>{children}</div>
    </div>
  );
}

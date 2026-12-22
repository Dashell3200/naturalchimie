import type { ReactNode } from "react";
import places from "../data/places.json" with { type: "json" };

/** Lieux jamais ouverts dans le jeu d'origine : ils n'ont pas de décor, on les montre sur la carte. */
const UNDRAWN = new Set(["apcata", "apgouf", "jzamph", "jzbaba", "gmnama", "gmorac", "skbibl", "skkali", "skhomc", "skbabi", "sksanc"]);
const VIEW = { width: 400, height: 246 };

export const sceneImage = (place: string) => (UNDRAWN.has(place) ? null : `/scenes/${place}.webp`);

/** Morceau du décor montré derrière la partie, cadré comme dans le jeu d'origine. */
export function sceneView(place: string) {
  const url = sceneImage(place);
  const [x, y] = places.find((p) => p.id === place)?.game.view ?? [0, 0];
  return url ? { url, offset: [-x, -y] as const } : null;
}

/** Musique qu'on entend en jouant dans ce lieu. */
export const placeMusic = (place: string) => places.find((p) => p.id === place)?.game.music ?? "gu1";

/** Décor d'un lieu, dans son cadre de bois. */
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

/** La scène d'un dialogue : le lieu, le personnage et sa bulle. */
export function Stage({ place, face, narration = false, children }: { place: string | null; face: string | null; narration?: boolean; children: ReactNode }) {
  return (
    <div className="stage">
      <Scene place={place}>{face && <img key={face.split("-")[0]} className="face" src={`/people/${face}.webp`} alt="" />}</Scene>
      <div className={narration ? "bubble narration" : "bubble"}>{children}</div>
    </div>
  );
}

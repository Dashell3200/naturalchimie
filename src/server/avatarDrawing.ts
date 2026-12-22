import { SCHOOL, type Frame } from "../avatarParts.ts";

/** Dessine un joueur à partir des 27 nombres de son apparence, comme le faisait le visionneur Flash. */

type Matrix = [number, number, number, number, number, number];
type Child = {
  id: number;
  at?: Matrix;
  /** Rang de l'apparence qui choisit l'image de ce calque. */
  part?: number;
  /** Rang de la couleur qui teinte ce calque. */
  color?: number;
  /** Cadre du portrait, jamais dessiné. */
  view?: true;
  /** Teinte fixe : facteurs puis décalages, pour rouge, vert, bleu et opacité. */
  tint?: number[];
  /** Image fixe, quel que soit le choix du joueur. */
  frame?: number;
  /** Mode de fusion avec ce qui est dessous. */
  blend?: string;
  /** Ce calque découpe les suivants. */
  masks?: number;
};
type Gradient = { kind: "linear" | "radial"; attributes: string; stops: [offset: string, color: string, opacity: number][] };
type Path = { d: string; fill?: string; opacity?: number; stroke?: string; width?: string; gradient?: Gradient };
export type AvatarData = {
  root: number;
  view: [number, number, number, number];
  /** Couleurs possibles : par école, puis par rang de couleur. */
  palettes: string[][][];
  clips: Record<string, Child[][]>;
  shapes: Record<string, Path[]>;
};

/** Les couleurs suivent les 16 calques à choisir dans la liste de l'apparence. */
const COLORS = 16;
const NO_TINT = [1, 1, 1, 1, 0, 0, 0, 0];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

const multiply = (p: Matrix, q: Matrix): Matrix => [
  p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1],
  p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5],
];
const chain = (outer: number[], inner: number[]) => [0, 1, 2, 3].map((i) => outer[i] * inner[i]).concat([0, 1, 2, 3].map((i) => outer[i] * inner[i + 4] + outer[i + 4]));
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const recolor = (hex: string, tint: number[]) =>
  "#" + channels(hex).map((c, i) => Math.round(Math.min(255, Math.max(0, c * tint[i] + tint[i + 4]))).toString(16).padStart(2, "0")).join("");
/** `_setColor` du SWF : le blanc devient la couleur choisie, le reste s'assombrit d'autant. */
const tintOf = (hex: string) => [1, 1, 1, 1, ...channels(hex).map((c) => c - 255), 0];
const round = (n: number) => Math.round(n * 1000) / 1000;
const matrixText = (m: Matrix) => `matrix(${m.map(round).join(" ")})`;

export function drawAvatar(data: AvatarData, face: number[], frame: Frame): string {
  const defs: string[] = [];
  let ids = 0;
  let view: [number, number, number, number] | null = null;
  const palette = data.palettes[face[SCHOOL] % data.palettes.length];

  const imageOf = (child: Child): Child[] | undefined => {
    const images = data.clips[child.id];
    return images?.[child.frame ?? (child.part === undefined ? 0 : (face[child.part] ?? 0) % images.length)];
  };
  const tintFor = (child: Child, tint: number[]) => {
    if (child.color === undefined) return child.tint ? chain(tint, child.tint) : tint;
    const colors = palette[child.color];
    return colors?.length ? chain(tint, tintOf(colors[(face[COLORS + child.color] ?? 0) % colors.length])) : tint;
  };

  const paint = (path: Path, tint: number[]) => {
    const opacity = (value: number) => Math.min(1, Math.max(0, value * tint[3] + tint[7] / 255));
    let fill = path.fill ? recolor(path.fill, tint) : "none";
    if (path.gradient) {
      const id = `g${ids++}`;
      const { kind, attributes, stops } = path.gradient;
      defs.push(`<${kind}Gradient id="${id}" ${attributes}>${stops.map(([offset, color, alpha]) => `<stop offset="${offset}" stop-color="${recolor(color, tint)}" stop-opacity="${round(opacity(alpha))}"/>`).join("")}</${kind}Gradient>`);
      fill = `url(#${id})`;
    }
    const alpha = path.gradient ? 1 : round(opacity(path.opacity ?? 1));
    const line = path.stroke ? ` stroke="${recolor(path.stroke, tint)}" stroke-width="${path.width}" stroke-linecap="round" stroke-linejoin="round"` : "";
    return `<path d="${path.d}" fill="${fill}" fill-rule="evenodd"${line}${alpha < 1 ? ` opacity="${alpha}"` : ""}/>`;
  };

  /** Contour d'un masque, mis à plat : un clipPath ne peut pas contenir de groupe. */
  const outline = (child: Child, at: Matrix): string => {
    const here = multiply(at, child.at ?? IDENTITY);
    const shape = data.shapes[child.id];
    if (shape) return shape.map((p) => `<path d="${p.d}" transform="${matrixText(here)}"/>`).join("");
    return (imageOf(child) ?? []).map((c) => outline(c, here)).join("");
  };

  const draw = (children: Child[], at: Matrix, tint: number[]): string => {
    let out = "";
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      // Un masque sans calque à découper reste invisible, comme dans Flash.
      if (child.masks !== undefined) {
        const id = `m${ids++}`;
        defs.push(`<clipPath id="${id}">${outline(child, IDENTITY)}</clipPath>`);
        out += `<g clip-path="url(#${id})">${draw(children.slice(i + 1, i + 1 + child.masks), at, tint)}</g>`;
        i += child.masks;
        continue;
      }
      const here = multiply(at, child.at ?? IDENTITY);
      if (child.view) {
        const [x, y, w, h] = data.view;
        view = [here[0] * x + here[4], here[3] * y + here[5], here[0] * w, here[3] * h];
        continue;
      }
      const own = tintFor(child, tint);
      const shape = data.shapes[child.id];
      const inside = shape ? shape.map((p) => paint(p, own)).join("") : draw(imageOf(child) ?? [], here, own);
      const place = child.at ? ` transform="${matrixText(child.at)}"` : "";
      const fusion = child.blend ? ` style="mix-blend-mode:${child.blend}"` : "";
      if (inside) out += place || fusion ? `<g${place}${fusion}>${inside}</g>` : inside;
    }
    return out;
  };

  const body = draw(data.clips[data.root][0].filter((c) => frame !== "figure" || c.part !== BACKGROUND), IDENTITY, NO_TINT);
  const box = frame === "portrait" && view ? view : FULL;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${(box as number[]).map(round).join(" ")}"><defs>${defs.join("")}</defs>${body}</svg>`;
}

/** Calque du décor, derrière le personnage. */
const BACKGROUND = 5;
/** Scène du visionneur d'origine. */
const FULL = [0, 0, 200, 300];

/**
 * Convertit les métamorphoses (esprits, livre, fantôme, squelette, fée) en données que le navigateur assemble.
 * Le SWF avatar_misc est perdu, mais sa source avatar_misc.fla est dans les archives de Motion Twin :
 * Naturalchimie2/fla/persos/library/avatar_misc.fla. C'est un zip de fichiers XML, à extraire d'abord.
 * Usage : node tools/convert-avatars-misc.ts <dossier extrait>
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AvatarData } from "../src/server/avatarDrawing.ts";

type Child = AvatarData["clips"][string][number][number];
type Matrix = NonNullable<Child["at"]>;
type Path = AvatarData["shapes"][string][number];
type Node = { tag: string; attributes: Record<string, string>; children: Node[] };
type Point = [number, number];
/** Du point `from` au point `to`, courbé vers `control` s'il existe. */
type Segment = { from: Point; to: Point; control?: Point };

const folder = process.argv[2];
if (!folder) throw new Error("usage : node tools/convert-avatars-misc.ts <dossier extrait>");
const round = (n: number, digits = 4) => Number(n.toFixed(digits));

/** Lecture du XML d'Adobe, qui n'a ni entité ni texte utile hors des attributs. */
function parse(text: string): Node {
  const root: Node = { tag: "", attributes: {}, children: [] };
  const open = [root];
  for (const [, closing, tag, attributes, single] of text.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "").matchAll(/<(\/?)([\w:]+)((?:\s+[\w:]+=(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g)) {
    if (closing) { open.pop(); continue; }
    const node: Node = { tag, attributes: Object.fromEntries([...attributes.matchAll(/([\w:]+)="([^"]*)"/g)].map(([, name, value]) => [name, value])), children: [] };
    open.at(-1)!.children.push(node);
    if (!single) open.push(node);
  }
  return root.children[0];
}
const inside = (node: Node | undefined, ...path: string[]) => path.reduce<Node | undefined>((n, tag) => n?.children.find((c) => c.tag === tag), node);
const all = (node: Node | undefined, ...path: string[]) => inside(node, ...path)?.children ?? [];

const symbols = new Map(
  readdirSync(join(folder, "LIBRARY"), { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".xml"))
    .map((file) => parse(readFileSync(join(folder, "LIBRARY", file), "utf8")))
    .map((node) => [node.attributes.name, node]),
);

const clips: AvatarData["clips"] = {};
const shapes: AvatarData["shapes"] = {};
const ids = new Map<string, number>();
let lastId = 0;
let view: AvatarData["view"];
const IDENTITY = "1,0,0,1,0,0";

function matrixOf(node: Node): Matrix {
  const m = inside(node, "matrix", "Matrix")?.attributes ?? {};
  const read = (name: string, fallback = 0) => Number(m[name] ?? fallback);
  return [round(read("a", 1)), round(read("b")), round(read("c")), round(read("d", 1)), round(read("tx"), 2), round(read("ty"), 2)];
}

/** Coordonnée en vingtièmes de pixel : décimale, ou `#hexadécimal.fraction` sur 24 et 8 bits. */
function coordinate(text: string): number {
  if (!text.startsWith("#")) return Number(text);
  const [whole, fraction = "0"] = text.slice(1).split(".");
  const n = parseInt(whole, 16);
  return (n >= 0x800000 ? n - 0x1000000 : n) + parseInt(fraction.padEnd(2, "0"), 16) / 256;
}

function segmentsOf(edges: string): Segment[] {
  const segments: Segment[] = [];
  let pen: Point = [0, 0];
  // « S » suivi d'un chiffre note une sélection dans l'éditeur.
  for (const [, kind, values] of edges.replace(/S\d/g, "").matchAll(/([!|[])([^!|[]*)/g)) {
    const n = values.trim().split(/\s+/).map(coordinate);
    if (n.some(Number.isNaN)) throw new Error(`tracé illisible : ${values}`);
    if (kind === "|") segments.push({ from: pen, to: [n[0], n[1]] });
    if (kind === "[") segments.push({ from: pen, control: [n[0], n[1]], to: [n[2], n[3]] });
    pen = kind === "[" ? [n[2], n[3]] : [n[0], n[1]];
  }
  return segments;
}

const px = ([x, y]: Point) => `${round(x / 20, 2)} ${round(y / 20, 2)}`;
const key = ([x, y]: Point) => `${x.toFixed(2)},${y.toFixed(2)}`;

/** Met bout à bout les segments qui bordent un remplissage, quel que soit leur ordre. */
function outline(segments: Segment[]): string {
  const starts = new Map<string, Segment[]>();
  for (const s of segments) starts.set(key(s.from), [...(starts.get(key(s.from)) ?? []), s]);
  const left = new Set(segments);
  let d = "";
  for (const first of segments) {
    if (!left.has(first)) continue;
    d += `M${px(first.from)}`;
    for (let s: Segment | undefined = first; s; s = starts.get(key(s.to))?.find((next) => left.has(next))) {
      left.delete(s);
      d += s.control ? `Q${px(s.control)} ${px(s.to)}` : `L${px(s.to)}`;
    }
  }
  return d;
}

function fillOf(style: Node): Partial<Path> {
  const [paint] = style.children;
  const alpha = (n: Node) => round(Number(n.attributes.alpha ?? 1), 3);
  if (paint.tag === "SolidColor") {
    const color = (paint.attributes.color ?? "#000000").toLowerCase();
    return alpha(paint) < 1 ? { fill: color, opacity: alpha(paint) } : { fill: color };
  }
  const radial = paint.tag === "RadialGradient";
  if (!radial && paint.tag !== "LinearGradient") throw new Error(`remplissage inconnu : ${paint.tag}`);
  // Un dégradé Flash occupe un carré de 32768 vingtièmes de pixel, que sa matrice met en place.
  const HALF = 819.2;
  const m = inside(paint, "matrix", "Matrix")?.attributes ?? {};
  const matrix = [Number(m.a ?? 1), Number(m.b ?? 0), Number(m.c ?? 0), Number(m.d ?? 1), Number(m.tx ?? 0), Number(m.ty ?? 0)].map((n) => round(n, 6)).join(" ");
  const focus = Number(paint.attributes.focalPointRatio ?? 0);
  return {
    gradient: {
      kind: radial ? "radial" : "linear",
      attributes: `${radial ? `cx="0" cy="0" r="${HALF}"${focus ? ` fx="${round(focus * HALF, 1)}" fy="0"` : ""}` : `x1="-${HALF}" x2="${HALF}"`} gradientUnits="userSpaceOnUse" gradientTransform="matrix(${matrix})"`,
      stops: all(paint).filter((n) => n.tag === "GradientEntry").map((n) => [String(round(Number(n.attributes.ratio), 3)), (n.attributes.color ?? "#000000").toLowerCase(), alpha(n)]),
    },
  };
}

function pathsOf(node: Node): Path[] {
  const borders = new Map<string, Segment[]>();
  const lines = new Map<string, Segment[]>();
  const add = (to: Map<string, Segment[]>, index: string | undefined, segments: Segment[]) => {
    if (index && index !== "0") to.set(index, [...(to.get(index) ?? []), ...segments]);
  };
  for (const { attributes } of all(node, "edges")) {
    if (!attributes.edges) continue; // `cubics` répète le même tracé
    const segments = segmentsOf(attributes.edges);
    add(borders, attributes.fillStyle1, segments);
    add(borders, attributes.fillStyle0, segments.map(({ from, to, control }) => ({ from: to, to: from, control })));
    add(lines, attributes.strokeStyle, segments);
  }
  const fills = all(node, "fills").flatMap((style) => {
    const segments = borders.get(style.attributes.index);
    return segments ? [{ d: outline(segments), ...fillOf(style) }] : [];
  });
  const strokes = all(node, "strokes").flatMap((style) => {
    const segments = lines.get(style.attributes.index);
    if (!segments) return [];
    const [stroke] = style.children;
    const { fill, opacity } = fillOf(inside(stroke, "fill")!);
    return [{ d: outline(segments), stroke: fill ?? "#000000", width: stroke.attributes.weight ?? "1", ...(opacity === undefined ? {} : { opacity }) }];
  });
  return [...fills, ...strokes];
}

/** Teinte de l'éditeur : mélange vers une couleur, vers le blanc ou vers le noir, et opacité. */
function tintOf(node: Node): number[] | undefined {
  const c = inside(node, "color", "Color")?.attributes;
  if (!c) return;
  const brightness = Number(c.brightness ?? 0);
  const amount = c.brightness === undefined ? Number(c.tintMultiplier ?? 0) : Math.abs(brightness);
  const target = c.brightness === undefined ? (c.tintColor ?? "#000000") : brightness > 0 ? "#ffffff" : "#000000";
  const tint = [1 - amount, 1 - amount, 1 - amount, Number(c.alphaMultiplier ?? 1), ...[1, 3, 5].map((i) => parseInt(target.slice(i, i + 2), 16) * amount), 0].map((n) => round(n, 3));
  return tint.join() === "1,1,1,1,0,0,0,0" ? undefined : tint;
}

/** Contenu d'une image clé. `progress` avance vers l'image clé suivante, entre 0 et 1. */
function childrenOf(elements: Node[], next: Node[], progress: number, turn: number): Child[] {
  return elements.flatMap((node, i): Child[] => {
    if (node.tag === "DOMDynamicText") return [];
    // Les éléments d'un groupe sont déjà placés par rapport au symbole.
    if (node.tag === "DOMGroup") return childrenOf(all(node, "members"), [], 0, 0);
    const child: Child = { id: 0 };
    let at = matrixOf(node);
    if (node.tag === "DOMShape") {
      let paths = pathsOf(node);
      if (progress && next[i]) paths = blend(paths, pathsOf(next[i]), at, matrixOf(next[i]), progress), at = [1, 0, 0, 1, 0, 0];
      if (!paths.length) return [];
      shapes[(child.id = ++lastId)] = paths;
    } else if (node.tag === "DOMSymbolInstance") {
      const { libraryItemName, name = "", symbolType, firstFrame = "0", blendMode } = node.attributes;
      if (name.startsWith("_palette")) return [];
      child.id = clipOf(libraryItemName);
      const number = (prefix: string) => (name.startsWith(prefix) && /\d/.test(name[prefix.length] ?? "") ? parseInt(name.slice(prefix.length)) : undefined);
      if (number("_p") !== undefined) child.part = number("_p");
      if (number("_col") !== undefined) child.color = number("_col");
      // Un graphique reste sur son image de départ, alors qu'un clip attend le choix du joueur.
      if (symbolType === "graphic" && clips[child.id].length > 1) child.frame = Number(firstFrame);
      if (name.startsWith("_view")) child.view = true;
      if (blendMode) child.blend = blendMode === "hardlight" ? "hard-light" : blendMode;
      const tint = tintOf(node);
      if (tint) child.tint = tint;
      if (turn) {
        const [cos, sin] = [Math.cos(turn * progress), Math.sin(turn * progress)];
        at = [round(cos), round(sin), round(-sin), round(cos), at[4], at[5]];
      }
    } else throw new Error(`élément inconnu : ${node.tag}`);
    if (at.join() !== IDENTITY) child.at = at;
    return [child];
  });
}

/** Forme intermédiaire entre deux dessins de même contour. */
function blend(from: Path[], to: Path[], a: Matrix, b: Matrix, progress: number): Path[] {
  const numbers = (path: Path, m: Matrix) => path.d.match(/-?[\d.]+/g)!.map((n, i) => Number(n) * (i % 2 ? m[3] : m[0]) + (i % 2 ? m[5] : m[4]));
  return from.map((path, i) => {
    const [start, end] = [numbers(path, a), numbers(to[i], b)];
    if (path.d.replace(/[-\d. ]+/g, "") !== to[i].d.replace(/[-\d. ]+/g, "")) throw new Error("contours différents");
    let at = 0;
    return { ...path, d: path.d.replace(/-?[\d.]+/g, () => String(round(start[at] + (end[at] - start[at++]) * progress, 2))) };
  });
}

function clipOf(name: string): number {
  const known = ids.get(name);
  if (known) return known;
  const id = ++lastId;
  ids.set(name, id);
  const layers = all(symbols.get(name), "timeline", "DOMTimeline", "layers").filter((l) => l.attributes.layerType !== "guide");
  const every = all(symbols.get(name), "timeline", "DOMTimeline", "layers");
  const length = Math.max(...layers.flatMap((l) => all(l, "frames").map((f) => Number(f.attributes.index) + Number(f.attributes.duration ?? 1))));
  if (!(length > 0)) throw new Error(`symbole illisible : ${name}`);
  clips[id] = Array.from({ length }, (_, at) => {
    const contentOf = (layer: Node) => {
      const frames = all(layer, "frames");
      const i = frames.findLastIndex((f) => Number(f.attributes.index) <= at);
      const { index, duration = "1", tweenType, motionTweenRotate, motionTweenRotateTimes = "1" } = frames[i].attributes;
      const step = at - Number(index);
      if (step >= Number(duration)) return [];
      const turn = motionTweenRotate ? 2 * Math.PI * Number(motionTweenRotateTimes) * (motionTweenRotate === "clockwise" ? 1 : -1) : 0;
      return childrenOf(all(frames[i], "elements"), tweenType ? all(frames[i + 1], "elements") : [], tweenType ? step / Number(duration) : 0, turn);
    };
    // Le premier calque du fichier est au-dessus des autres. Un masque passe avant ce qu'il découpe.
    const image: Child[] = [];
    for (const layer of layers.toReversed()) {
      if (layer.attributes.parentLayerIndex !== undefined && every[Number(layer.attributes.parentLayerIndex)].attributes.layerType === "mask") continue;
      const own = contentOf(layer);
      if (layer.attributes.layerType !== "mask") { image.push(...own); continue; }
      const cut = layers.toReversed().filter((l) => l.attributes.parentLayerIndex === String(every.indexOf(layer))).flatMap(contentOf);
      if (own.length > 1) throw new Error("masque en plusieurs morceaux");
      if (own.length && cut.length) image.push({ ...own[0], masks: cut.length }, ...cut);
    }
    return image;
  });
  return id;
}

/** Nuancier : des carrés de 11 px, une ligne par rang de couleur. Le blanc termine la ligne. */
const swatches = (id: number, at: Matrix, school: number): { box: number[]; color: string }[] =>
  shapes[id]
    ? shapes[id].flatMap((p) => {
        if (!p.fill) return [];
        return p.d.split("M").filter(Boolean).map((part) => {
          const n = part.match(/-?[\d.]+/g)!.map(Number);
          const xs = n.filter((_, i) => i % 2 === 0).map((x) => x * at[0] + at[4]);
          const ys = n.filter((_, i) => i % 2 === 1).map((y) => y * at[3] + at[5]);
          return { box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], color: p.fill! };
        });
      })
    : clips[id][school % clips[id].length].flatMap((c) => {
        const m = c.at ?? [1, 0, 0, 1, 0, 0];
        return swatches(c.id, [at[0] * m[0], 0, 0, at[3] * m[3], at[0] * m[4] + at[4], at[3] * m[5] + at[5]], school);
      });
const palette = clipOf("jeezara/palette");
const palettes = Array.from({ length: 5 }, (_, school) => {
  const boxes = swatches(palette, [1, 0, 0, 1, 0, 0], school);
  return Array.from({ length: 11 }, (_, row) => {
    const colors: string[] = [];
    for (;;) {
      const [x, y] = [colors.length * 11 + 5, row * 11 + 5];
      const color = boxes.findLast(({ box }) => box[0] <= x && box[1] <= y && box[2] >= x && box[3] >= y)?.color;
      if (!color || color === "#ffffff") return colors;
      colors.push(color);
    }
  });
});
console.log("couleurs :", palettes.map((p) => p.map((c) => c.length).join(" ")));

const root = clipOf("alchemist");
const viewClip = clipOf("____misc____/cadre");
{
  const n = shapes[clips[viewClip][0][0].id][0].d.match(/-?[\d.]+/g)!.map(Number);
  const [xs, ys] = [n.filter((_, i) => i % 2 === 0), n.filter((_, i) => i % 2 === 1)];
  view = [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
}

/** Ne garde que ce que les métamorphoses utilisent. */
const used = new Set<number>();
const visit = (id: number) => {
  if (used.has(id) || id === viewClip) return;
  used.add(id);
  for (const image of clips[id] ?? []) image.forEach((c) => visit(c.id));
};
visit(root);
const keep = <T>(from: Record<string, T>) => Object.fromEntries(Object.entries(from).filter(([id]) => used.has(Number(id))));
const data: AvatarData = { root, view, palettes, clips: keep(clips), shapes: keep(shapes) };
const text = JSON.stringify(data);
writeFileSync(new URL("../src/data/avatarMisc.json", import.meta.url), text);
console.log(`${Object.keys(data.clips).length} assemblages, ${Object.keys(data.shapes).length} dessins, ${Math.round(text.length / 1024)} Ko`);

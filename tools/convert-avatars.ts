/**
 * Convertit les personnages des joueurs (persos_lib.swf) en données que le navigateur assemble.
 * Usage : node tools/convert-avatars.ts <persos_lib.swf> <dossier shapes/SVG exporté par FFDec>
 * Les deux viennent de https://gitlab.com/eternaltwin/naturalchimie/naturalchimie3-extra.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import type { AvatarData } from "../src/server/avatarDrawing.ts";

const [swfFile, svgFolder] = process.argv.slice(2);
if (!svgFolder) throw new Error("usage : node tools/convert-avatars.ts <persos_lib.swf> <shapes/SVG>");
const packed = readFileSync(swfFile);
const swf = Buffer.concat([packed.subarray(0, 8), packed.toString("latin1", 0, 1) === "C" ? inflateSync(packed.subarray(8)) : packed.subarray(8)]);
type Child = AvatarData["clips"][string][number][number];
type Matrix = NonNullable<Child["at"]>;
type Path = AvatarData["shapes"][string][number];
const round = (n: number, digits = 4) => Number(n.toFixed(digits));

class Bits {
  at: number;
  constructor(byte: number) { this.at = byte * 8; }
  unsigned(count: number) {
    let value = 0;
    for (let i = 0; i < count; i++, this.at++) value = value * 2 + ((swf[this.at >> 3] >> (7 - (this.at & 7))) & 1);
    return value;
  }
  signed(count: number) {
    const value = this.unsigned(count);
    return count && value >= 2 ** (count - 1) ? value - 2 ** count : value;
  }
  align() { this.at = Math.ceil(this.at / 8) * 8; }
  get byte() { return this.at / 8; }
}

function readMatrix(bits: Bits): Matrix {
  const pair = (fallback: number): [number, number] => {
    if (!bits.unsigned(1)) return [fallback, fallback];
    const size = bits.unsigned(5);
    return [bits.signed(size) / 65536, bits.signed(size) / 65536];
  };
  const [a, d] = pair(1);
  const [b, c] = pair(0);
  const size = bits.unsigned(5);
  const [e, f] = [bits.signed(size) / 20, bits.signed(size) / 20];
  bits.align();
  return [round(a), round(b), round(c), round(d), round(e, 2), round(f, 2)];
}

function readTint(bits: Bits): number[] {
  const hasAdd = bits.unsigned(1);
  const hasMultiply = bits.unsigned(1);
  const size = bits.unsigned(4);
  const four = () => [0, 1, 2, 3].map(() => bits.signed(size));
  const factors = hasMultiply ? four().map((n) => round(n / 256)) : [1, 1, 1, 1];
  const added = hasAdd ? four() : [0, 0, 0, 0];
  bits.align();
  return [...factors, ...added];
}

type Placed = { id: number; at?: Matrix; tint?: number[]; name?: string; clip?: number };
const clips: AvatarData["clips"] = {};
let viewClip = 0;
let root = 0;

function* tags(from: number, to: number) {
  for (let p = from; p < to; ) {
    const head = swf.readUInt16LE(p);
    p += 2;
    let length = head & 63;
    if (length === 63) { length = swf.readUInt32LE(p); p += 4; }
    yield { code: head >> 6, start: p, end: p + length };
    if (head >> 6 === 0) return;
    p += length;
  }
}

function toChild({ id, at, tint, name = "", clip }: Placed, depth: number, all: [number, Placed][]): Child {
  const number = (prefix: string) => (name.startsWith(prefix) && /\d/.test(name[prefix.length] ?? "") ? parseInt(name.slice(prefix.length, prefix.length + 2)) : undefined);
  if (name.startsWith("_view")) viewClip = id;
  const child: Child = { id };
  if (at && at.join() !== "1,0,0,1,0,0") child.at = at;
  if (number("_p") !== undefined) child.part = number("_p");
  if (number("_col") !== undefined) child.color = number("_col");
  if (name.startsWith("_view")) child.view = true;
  if (tint && tint.join() !== "1,1,1,1,0,0,0,0") child.tint = tint;
  if (clip) child.masks = all.filter(([d]) => d > depth && d <= clip).length;
  return child;
}

function readClip(from: number, to: number): Child[][] {
  const shown = new Map<number, Placed>();
  const images: Child[][] = [];
  for (const { code, start, end } of tags(from, to)) {
    if (code === 28) shown.delete(swf.readUInt16LE(start));
    if (code === 1) {
      const all = [...shown].sort(([a], [b]) => a - b);
      images.push(all.filter(([, p]) => !p.name?.startsWith("_palette")).map(([depth, p]) => toChild(p, depth, all)));
    }
    if (code !== 26 && code !== 70) continue;
    const flags = swf[start];
    const more = code === 70 ? swf[start + 1] : 0;
    let p = start + (code === 70 ? 2 : 1);
    const depth = swf.readUInt16LE(p);
    p += 2;
    const placed: Placed = flags & 1 ? { ...shown.get(depth)! } : { id: 0 };
    if (more & 8) throw new Error("classe importée inattendue");
    if (flags & 2) { placed.id = swf.readUInt16LE(p); p += 2; }
    const bits = new Bits(p);
    if (flags & 4) placed.at = readMatrix(bits);
    if (flags & 8) placed.tint = readTint(bits);
    p = bits.byte;
    if (flags & 16) p += 2;
    if (flags & 32) { const stop = swf.indexOf(0, p); placed.name = swf.toString("latin1", p, stop); p = stop + 1; }
    if (flags & 64) placed.clip = swf.readUInt16LE(p);
    if (p > end) throw new Error("calque illisible");
    shown.set(depth, placed);
  }
  return images;
}

const header = new Bits(8);
const size = header.unsigned(5);
header.at += size * 4;
header.align();
const bounds = new Map<number, [number, number, number, number]>();
for (const { code, start, end } of tags(header.byte + 4, swf.length)) {
  if (code === 39) clips[swf.readUInt16LE(start)] = readClip(start + 4, end);
  if ([2, 22, 32, 83].includes(code)) {
    const bits = new Bits(start + 2);
    const n = bits.unsigned(5);
    const [x0, x1, y0, y1] = [0, 1, 2, 3].map(() => bits.signed(n) / 20);
    bounds.set(swf.readUInt16LE(start), [x0, y0, round(x1 - x0, 2), round(y1 - y0, 2)]);
  }
  if (code === 56) {
    let p = start + 2;
    for (let i = swf.readUInt16LE(start); i > 0; i--) {
      const stop = swf.indexOf(0, p + 2);
      if (swf.toString("latin1", p + 2, stop) === "alchemist") root = swf.readUInt16LE(p);
      p = stop + 1;
    }
  }
}
const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const shapes: AvatarData["shapes"] = {};
for (const file of readdirSync(svgFolder)) {
  const svg = readFileSync(join(svgFolder, file), "utf8");
  const gradients = new Map<string, Path["gradient"]>();
  for (const [, kind, tag, stops] of svg.matchAll(/<(linear|radial)Gradient([^>]*)>([\s\S]*?)<\/\1Gradient>/g)) {
    const kept = ["cx", "cy", "fx", "fy", "r", "x1", "x2", "y1", "y2", "gradientTransform", "gradientUnits", "spreadMethod"].flatMap((n) => (attribute(tag, n) ? [`${n}="${attribute(tag, n)}"`] : []));
    gradients.set(attribute(tag, "id")!, {
      kind: kind as "linear" | "radial",
      attributes: kept.join(" "),
      stops: [...stops.matchAll(/<stop[^>]*>/g)].map(([s]) => [String(round(Number(attribute(s, "offset")), 3)), attribute(s, "stop-color")!, round(Number(attribute(s, "stop-opacity") ?? 1), 3)]),
    });
  }
  shapes[file.slice(0, -4)] = [...svg.matchAll(/<path[^>]*>/g)].map(([tag]) => {
    const fill = attribute(tag, "fill")!;
    const stroke = attribute(tag, "stroke");
    const path: Path = { d: attribute(tag, "d")!.replaceAll(".0 ", " ").replace(/\.0$/, "") };
    const gradient = /^url\(#(.+)\)$/.exec(fill)?.[1];
    if (gradient) path.gradient = gradients.get(gradient);
    else if (fill !== "none") path.fill = fill;
    if (attribute(tag, "fill-opacity")) path.opacity = round(Number(attribute(tag, "fill-opacity")), 3);
    if (stroke && stroke !== "none") {
      path.stroke = stroke;
      path.width = attribute(tag, "stroke-width");
      if (attribute(tag, "stroke-opacity")) path.opacity = round(Number(attribute(tag, "stroke-opacity")), 3);
    }
    return path;
  });
}

/** Nuancier : des carrés de 11 px, une ligne par rang de couleur. Le blanc termine la ligne. */
const PALETTE = 216;
const swatches = (id: number, at: Matrix, school: number): { box: number[]; color: string }[] => {
  const shape = shapes[id];
  if (shape) {
    return shape.flatMap((p) => {
      if (!p.fill) return [];
      return p.d.split("M").filter(Boolean).map((part) => {
        const n = part.match(/-?[\d.]+/g)!.map(Number);
        const xs = n.filter((_, i) => i % 2 === 0).map((x) => x * at[0] + at[4]);
        const ys = n.filter((_, i) => i % 2 === 1).map((y) => y * at[3] + at[5]);
        return { box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], color: p.fill! };
      });
    });
  }
  const images = clips[id];
  return images[school % images.length].flatMap((c) => {
    const m = c.at ?? [1, 0, 0, 1, 0, 0];
    return swatches(c.id, [at[0] * m[0], 0, 0, at[3] * m[3], at[0] * m[4] + at[4], at[3] * m[5] + at[5]], c.part === undefined ? 0 : school);
  });
};
const schools = Math.max(...clips[PALETTE][0].map((c) => clips[c.id]?.length ?? 1));
const palettes = Array.from({ length: schools }, (_, school) => {
  const boxes = swatches(PALETTE, [1, 0, 0, 1, 0, 0], school);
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

/** Ne garde que ce que le personnage utilise. */
const used = new Set<number>();
const visit = (id: number) => {
  if (used.has(id)) return;
  used.add(id);
  for (const image of clips[id] ?? []) image.forEach((c) => visit(c.id));
};
visit(root);
const keep = <T>(all: Record<string, T>) => Object.fromEntries(Object.entries(all).filter(([id]) => used.has(Number(id)) && Number(id) !== viewClip));
const viewShape = clips[viewClip][0][0];
const [vx, vy, vw, vh] = bounds.get(viewShape.id)!;
const vm = viewShape.at ?? [1, 0, 0, 1, 0, 0];
const missing = [...used].filter((id) => !clips[id] && !shapes[id]);
if (missing.length) throw new Error(`dessins manquants : ${missing}`);
const data: AvatarData = { root: root, view: [vx * vm[0] + vm[4], vy * vm[3] + vm[5], vw * vm[0], vh * vm[3]], palettes, clips: keep(clips), shapes: keep(shapes) };
const text = JSON.stringify(data);
writeFileSync(new URL("../src/data/avatar.json", import.meta.url), text);
console.log(`${Object.keys(data.clips).length} assemblages, ${Object.keys(data.shapes).length} dessins, ${Math.round(text.length / 1024)} Ko`);

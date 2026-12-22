/**
 * Tire de mapData.swf le contour de chaque lieu, les pierres du chemin survolé et les deux drapeaux de la carte.
 * Usage : node tools/convert-map.ts <mapData.swf> <dossier shapes/SVG exporté par JPEXS>
 * Les deux viennent de https://gitlab.com/eternaltwin/naturalchimie/naturalchimie3-extra.
 */
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { openPlaces } from "../src/server/places.ts";

const [swfFile, svgFolder] = process.argv.slice(2);
if (!svgFolder) throw new Error("usage : node tools/convert-map.ts <mapData.swf> <shapes/SVG>");
const swf = inflateSync(readFileSync(swfFile).subarray(8));

/** Symboles exportés : nom et numéro. Chacun contient une seule forme, sans décalage, numérotée juste avant lui. */
const symbols = new Map<string, number>();
for (let p = Math.ceil((5 + 4 * (swf[0] >> 3)) / 8) + 4; p < swf.length; ) {
  const head = swf.readUInt16LE(p);
  p += 2;
  let length = head & 63;
  if (length === 63) { length = swf.readUInt32LE(p); p += 4; }
  if (head >> 6 === 56) {
    let q = p + 2;
    for (let i = swf.readUInt16LE(p); i > 0; i--) {
      const stop = swf.indexOf(0, q + 2);
      symbols.set(swf.toString("latin1", q + 2, stop), swf.readUInt16LE(q));
      q = stop + 1;
    }
  }
  p += length;
}
const svgOf = (id: number) => join(svgFolder, `${id}.svg`);
const outline = (id: number) => [...readFileSync(svgOf(id), "utf8").matchAll(/<path d="([^"]*)"/g)].map(([, d]) => d.replace(/\.0(?!\d)/g, "")).join(" ");

const places = Object.fromEntries(openPlaces.map(({ id, name }) => {
  const symbol = symbols.get(id);
  if (!symbol) throw new Error(`contour absent : ${name}`);
  return [id, outline(symbol - 1)];
}));
const STONES = [21, 22, 23, 24, 25];
writeFileSync(new URL("../src/data/mapShapes.json", import.meta.url), JSON.stringify({ places, stones: STONES.map(outline) }, null, 1) + "\n");
copyFileSync(svgOf(symbols.get("questico")! - 1), new URL("../public/map/quest.svg", import.meta.url));
copyFileSync(svgOf(symbols.get("cupico")! - 1), new URL("../public/map/cup.svg", import.meta.url));
console.log(`${Object.keys(places).length} lieux`);

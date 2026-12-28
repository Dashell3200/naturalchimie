import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import help from "../source/client/data/help.json" with { type: "json" };
import mapShapes from "../source/client/data/mapShapes.json" with { type: "json" };
import { itemImage } from "../source/client/src/components/items.tsx";
import { belongingImage, belongings } from "../source/server/src/models/player/belongings.ts";
import { dialogs, faceOf } from "../source/server/src/models/quests/dialogData.ts";
import { SMILEYS } from "@naturalchimie/common/community.ts";
import { sceneImage } from "../source/client/src/components/Stage.tsx";
import { elements, readData, readSharedData } from "../source/server/src/models/world/items.ts";
import { openPlaces } from "../source/server/src/models/world/places.ts";
import { keepers } from "../source/server/src/models/world/keeper.ts";
import { recipes } from "../source/server/src/models/world/recipes.ts";
import { merchants } from "../source/server/src/models/world/merchants.ts";

const missing = (files: string[]) => files.filter((f) => !existsSync(`source/client/public${f}`));

describe("images", () => {
  it("dessine chaque élément et chaque objet", () => {
    // The joker only appears in recipes. « Sct » items are shown with the image of their knowledge.
    const objects = readSharedData<{ id: string }[]>("objects").map((o) => o.id).filter((id) => id !== "Joker" && !id.startsWith("Sct("));
    expect(missing([...objects, ...elements.map((e) => `Elt(${e.id})`)].map(itemImage))).toEqual([]);
  });

  it("a le dessin animé de chaque case possible dans une partie", () => {
    const { sprites } = JSON.parse(readFileSync("source/client/public/game/items.json", "utf8")) as { sprites: Record<string, unknown> };
    const cells = readSharedData<{ id: string }[]>("objects").map((o) => o.id).filter((id) => id !== "Joker");
    expect([...cells, "Neutral", "NowelBall", ...elements.map((e) => `Elt(${e.id})`)].filter((id) => !sprites[id])).toEqual([]);
  });

  it("a le contour de chaque lieu ouvert et les dessins de la carte", () => {
    const outlines: Record<string, string> = mapShapes.places;
    expect(openPlaces.map((p) => p.id).filter((id) => !/^M[-.\d]/.test(outlines[id] ?? ""))).toEqual([]);
    // A misread number would send the line very far from the place.
    expect(Object.entries(outlines).filter(([, d]) => d.match(/-?[\d.]+/g)!.some((n) => Math.abs(Number(n)) > 100)).map(([id]) => id)).toEqual([]);
    expect(missing(["quest.svg", "cup.svg", "pa.webp", "leaves.webp", "tired.webp", ...readData<{ id: string }[]>("teleporters").map((t) => `${t.id}.webp`)].map((f) => `/map/${f}`))).toEqual([]);
  });

  it("a la carte de chaque résultat du chaudron et le visage de chaque réplique du gardien", () => {
    const { sprites } = JSON.parse(readFileSync("source/client/public/cauldron/sheet.json", "utf8")) as { sprites: Record<string, unknown> };
    const numbers = recipes.flatMap(({ result }) => {
      switch (result.type) {
        case "add": return [`nitem_${result.quantity}`];
        case "win": return [result.gold ? `ngold_${result.gold}` : `ntoken_${result.tokens}`];
        case "smiley": return [`nsmile_${result.quantity}`];
        default: return [];
      }
    });
    expect([...new Set(numbers)].filter((n) => !sprites[n])).toEqual([]);
    const remarks = keepers.flatMap((k) => [k.forbidden, k.fail, k.luck, ...k.goOut, ...k.success].map((r) => ({ look: k.look, ...r })));
    expect(remarks.filter((r) => !r.text || !faceOf(r.look, r.frame))).toEqual([]);
    expect(missing(remarks.map((r) => `/people/${faceOf(r.look, r.frame)}.webp`))).toEqual([]);
  });

  it("a les chiffres d'origine des récompenses", () => {
    expect(missing(["xp", "kubor", "element"].flatMap((kind) => Array.from({ length: 10 }, (_, n) => `/font/${kind}/${n}.png`)))).toEqual([]);
  });

  it("a le décor de chaque lieu ouvert et l'image de chaque smiley", () => {
    expect(missing(openPlaces.map((p) => sceneImage(p.id) ?? `/scenes/${p.id}.webp`))).toEqual([]);
    expect(missing(SMILEYS.map((id) => `/smileys/${id}.gif`))).toEqual([]);
  });

  it("dessine chaque article de boutique", () => {
    expect(missing(merchants.flatMap((m) => m.products.map((p) => (p.item ? itemImage(p.item) : p.image ?? `/${m.id}/${p.id}`))))).toEqual([]);
  });

  it("illustre chaque chapitre de l'aide et chaque objet de collection retrouvé", () => {
    expect(missing(help.sections.flatMap((s) => s.blocks.flatMap((b) => ("image" in b ? [b.image] : []))))).toEqual([]);
    // Drawings absent from all sources. None of these items can be obtained in the game.
    expect(missing(belongings.map((b) => belongingImage(b.id)))).toEqual(["runepp", "vcup", "bcup", "acup"].map(belongingImage));
  });

  it("dessine chaque personnage retrouvé", () => {
    const lookless = new Set<string>();
    const files = [...dialogs.flatMap((d) => [undefined, ...Object.values(d.phases).filter((p) => !p.narration).map((p) => p.frame)].map((frame) => [d.look, frame] as const)), ...merchants.map((m) => [m.look, undefined] as const)].flatMap(([look, frame]) => {
      const face = faceOf(look, frame);
      if (!face) lookless.add(frame?.includes(":") ? frame.split(":")[0] : look);
      return face ? [`/people/${face}.webp`] : [];
    });
    expect(missing(files)).toEqual([]);
    expect([...lookless].sort()).toEqual(["", "test"]);
  }, 30_000);
});

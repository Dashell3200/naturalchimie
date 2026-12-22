import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { itemImage } from "../src/client/items.tsx";
import { dialogs, faceOf } from "../src/server/dialogData.ts";
import { elements, readData } from "../src/server/items.ts";
import { merchants } from "../src/server/merchants.ts";

const missing = (files: string[]) => files.filter((f) => !existsSync(`public${f}`));

describe("images", () => {
  it("dessine chaque élément et chaque objet", () => {
    // Le joker n'apparaît que dans les recettes. Les objets de coupe attendent l'étape 4.
    const objects = readData<{ id: string }[]>("objects").map((o) => o.id).filter((id) => id !== "Joker" && !id.startsWith("Sct("));
    expect(missing([...objects, ...elements.map((e) => `Elt(${e.id})`)].map(itemImage))).toEqual([]);
  });

  it("dessine chaque personnage retrouvé", () => {
    const lookless = new Set<string>();
    const files = [...dialogs.flatMap((d) => [undefined, ...Object.values(d.phases).filter((p) => !p.narration).map((p) => p.frame)].map((frame) => [d.look, frame] as const)), ...merchants.map((m) => [m.look, undefined] as const)].flatMap(([look, frame]) => {
      const face = faceOf(look, frame);
      if (!face) lookless.add(frame?.includes(":") ? frame.split(":")[0] : look);
      return face ? [`/people/${face}.webp`] : [];
    });
    expect(missing(files)).toEqual([]);
    expect([...lookless].sort()).toEqual(["", "skdaft", "skmelch", "skprofb", "sksellmedi", "test"]);
  });
});

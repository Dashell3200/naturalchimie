import { describe, expect, it } from "vitest";
import { isBehind, Ring, RING_SIZE, TURN } from "../source/client/src/cauldron/ring.ts";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `Elt(${i})`);

describe("ingrédients autour du chaudron", () => {
  it("se répartissent de part et d'autre du devant", () => {
    const { slots, waiting } = new Ring(ids(3));
    expect(waiting).toEqual([]);
    expect(slots[1].angle).toBeCloseTo(0);
    expect(slots[2].angle).toBeCloseTo(TURN - slots[0].angle);
  });

  it.each([-1, 1])("passent tous devant quand ils sont trop nombreux, sans se perdre (sens %i)", (side) => {
    const ring = new Ring(ids(30));
    expect(ring.slots).toHaveLength(RING_SIZE);
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) {
      ring.turn(side * 0.05);
      for (const s of ring.slots) if (!isBehind(s.angle)) seen.add(s.id);
      expect(new Set(ring.ids).size).toBe(30);
    }
    expect(seen.size).toBe(30);
  });

  it("s'arrêtent peu après qu'on relâche la flèche", () => {
    const ring = new Ring(ids(5));
    ring.push(1);
    ring.update(1);
    ring.brake();
    for (let i = 0; i < 25; i++) ring.update(1);
    const before = ring.slots[0].angle;
    ring.update(1);
    expect(ring.slots[0].angle).toBe(before);
  });

  it("amènent devant un ingrédient caché, et font une place aux nouveaux", () => {
    const ring = new Ring(ids(30));
    ring.bring("Elt(29)");
    expect(isBehind(ring.angleOf("Elt(29)")!)).toBe(false);
    ring.add("Wombat");
    expect(ring.ids).toHaveLength(31);
    expect(ring.angleOf("Alchimoth")).toBeNull();
  });
});

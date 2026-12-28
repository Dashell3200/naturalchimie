import { gradeName, reputationName } from "@naturalchimie/common/names.ts";
import { french } from "./french.ts";
import { describe, expect, it } from "vitest";
import { explain, isTrue, parseCondition, type Facts } from "../source/server/src/models/world/conditions.ts";
import { places } from "../source/server/src/models/world/places.ts";
import { xpNeeded } from "../source/server/src/models/player/progress.ts";
import { leavingCost, leavingLoss, playReputation, reputationRank, welcomeReputation } from "../source/server/src/models/world/schools.ts";

const facts = (changes: Partial<Facts> = {}): Facts => ({
  username: "Zora", school: "gu", grade: 0, gold: 0, tokens: 5, items: {}, quests: new Set(), quest: null, family: 0, season: null, weekday: 0, photo: false, reputations: { gu: 0, ap: 0, jz: 0, gm: 0, sk: 0 }, belongings: new Set(), ranks: new Map(), ...changes,
});
const check = (source: string, changes: Partial<Facts> = {}) => isTrue(parseCondition(source), facts(changes));

describe("conditions", () => {
  it("lit les tests simples", () => {
    expect(check("sch(ap)", { school: "ap" })).toBe(true);
    expect(check("!sch(ap)")).toBe(true);
    expect(check("grade(,3)", { grade: 3 })).toBe(true);
    expect(check("grade(ap,3)", { grade: 3, school: "jz" })).toBe(false);
    expect(check("hascollection(cpoum)", { belongings: new Set(["cpoum"]) })).toBe(true);
    expect(check("rank(cloth,2)", { ranks: new Map([["cloth", 2]]) })).toBe(true);
    expect(check("disable()+sch(gu)")).toBe(false);
  });

  it("suit l'ordre de lecture de Script.hx, sans priorité entre « et » et « ou »", () => {
    // false and (true or true): false, whereas a usual reading would give true
    expect(check("sch(ap)+sch(gu)|sch(gu)")).toBe(false);
    expect(check("(sch(ap)+sch(gu))|sch(gu)")).toBe(true);
    expect(check("!sch(gu)|sch(gu)")).toBe(true);
  });

  it("refuse une condition mal écrite", () => {
    for (const source of ["", "sch(ap", "inconnu(1)", "sch(ap))", "sch(ap)&sch(jz)"]) expect(() => parseCondition(source)).toThrow();
  });

  it("explique la règle qui concerne le joueur", () => {
    const rule = parseCondition("fsch(ap,3,2)|reput(ap,2)");
    expect(french(explain(rule, facts()))).toBe("réputation « On se rappelle » auprès d'Audepint");
    expect(french(explain(rule, facts({ school: "ap" })))).toContain("niveau 3");
  });
});

describe("réputation", () => {
  it("suit les paliers de l'archive", () => {
    expect([-151, -150, -41, -40, -1, 0, 59, 60, 529, 530, 18670].map(reputationRank)).toEqual([-3, -2, -2, -1, -1, 0, 0, 1, 1, 2, 5]);
    expect(french(reputationName(-3))).toBe("Paria");
    expect(french(reputationName(5))).toBe("Pistonné");
  });

  it("dépend de l'école du joueur et de celle du lieu", () => {
    expect(playReputation("ap", "ap", 1)).toEqual({ ap: 4 });
    expect(playReputation("ap", "jz", 1)).toEqual({ jz: 3 });
    expect(playReputation("ap", "gm", 1)).toEqual({ gm: 2, ap: -3 });
    expect(playReputation("gu", "gu", 1)).toEqual({ gu: 3 });
    expect(playReputation("ap", "ap", 2.5)).toEqual({ ap: 10 });
    expect(playReputation("ap", "ap", 0)).toEqual({ ap: 2 });
    expect(playReputation("ap", "gm", 0)).toEqual({ gm: 1, ap: -3 });
  });

  it("donne une première impression selon les rivalités", () => {
    expect(welcomeReputation("jz")).toEqual({ ap: 30, jz: 60, gm: 30, sk: -40 });
  });

  it("fait payer les départs de plus en plus cher", () => {
    expect([0, 1, 2, 9].map(leavingCost)).toEqual([900, 2500, 6000, 6000]);
    expect(leavingLoss(100)).toBe(-15);
    expect(leavingLoss(-20)).toBe(-0);
  });
});

describe("niveaux", () => {
  it("s'arrête au niveau 19, le dernier que nomme l'archive", () => {
    expect(xpNeeded(14)).toBe(4650);
    expect(xpNeeded(15)).toBe(6400);
    expect(xpNeeded(19)).toBeNull();
    for (let grade = 0; grade <= 19; grade++) expect(french(gradeName(grade))).not.toContain("names.");
  });
});

describe("carte", () => {
  it("chaque chemin a un retour", () => {
    const oneWay = places.flatMap((p) => p.moves.filter((m) => !places.find((q) => q.id === m.to)!.moves.some((b) => b.to === p.id)).map((m) => `${p.id} ${m.to}`));
    expect(oneWay).toEqual([]);
  });
});

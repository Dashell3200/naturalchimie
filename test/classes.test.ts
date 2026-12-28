import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_MEMBERS } from "@naturalchimie/common/classRules.ts";
import { raceAt } from "../server/src/race.ts";
import { db, expectBalancedLedger, password, player, type Call } from "./server.ts";

const TRUCE = new Date("2026-12-22T12:00:00Z");
const RACE = new Date("2026-12-28T12:00:00Z");

describe("calendrier de la lutte", () => {
  it("alterne trois semaines de lutte et une de trêve, comme le jeu d'origine", () => {
    // The original history shows one end on 22/01/22 and the next on 19/02/22, at 0:30.
    expect(raceAt(new Date("2022-01-21T23:29:00Z"))).toEqual({ season: 0, running: true, until: "2022-01-22" });
    expect(raceAt(new Date("2022-01-21T23:30:00Z"))).toEqual({ season: 0, running: false, until: "2022-01-29" });
    expect(raceAt(new Date("2022-02-08T12:00:00Z"))).toEqual({ season: 1, running: true, until: "2022-02-19" });
  });

  it("bascule à minuit et demi à Paris, été comme hiver", () => {
    const summer = raceAt(new Date("2026-07-10T12:00:00Z")).until;
    expect(raceAt(new Date(`${summer}T00:00:00Z`)).until).not.toBe(summer);
    expect(raceAt(new Date(Date.parse(`${summer}T00:00:00Z`) - 91 * 60 * 1000)).until).toBe(summer);
    expect(raceAt(TRUCE)).toMatchObject({ running: false, until: "2026-12-26" });
    expect(raceAt(RACE)).toMatchObject({ running: true, until: "2027-01-16" });
  });
});

describe("classes", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: TRUCE }));
  afterEach(() => void vi.useRealTimers());

  /** A player ready to join a class, with a log that explains their kubors. */
  async function schooled(name: string, { school = "ap", grade = 3, gold = 5000 } = {}) {
    const call = await player(name);
    await db.query("UPDATE players SET school = $2, grade = $3, gold = $4 WHERE user_id = (SELECT id FROM users WHERE username = $1)", [name, school, grade, gold]);
    await db.query("INSERT INTO ledger (user_id, item, delta, cause) SELECT id, 'gold', $2, 'test' FROM users WHERE username = $1", [name, gold]);
    return call;
  }
  const me = async (call: Call) => (await call("GET", "/api/me")).body;
  const own = async (call: Call) => (await call("GET", "/api/class")).body;
  async function founded(name = "Altus") {
    const call = await schooled(name);
    const { status, body } = await call("POST", "/api/classes", { name: "Les Potions" });
    expect(status).toBe(201);
    return { boss: call, id: body.id as number };
  }
  async function joined(boss: Call, id: number, name: string) {
    const call = await schooled(name);
    expect((await call("POST", `/api/classes/${id}/apply`)).status).toBe(204);
    expect((await boss("POST", `/api/class/applicants/${name}`, { accept: true })).status).toBe(204);
    return call;
  }

  it("crée une classe contre 1500 kubors", async () => {
    const { boss, id } = await founded();
    expect(await me(boss)).toMatchObject({ gold: 3500, schoolClass: { id, name: "Les Potions" } });
    expect(await own(boss)).toMatchObject({ rights: ["delegate"], gold: 0, members: [{ username: "Altus" }], log: [{ kind: "created", author: "Altus" }] });
    expect((await boss("POST", "/api/classes", { name: "Une autre" })).status).toBe(409);
    const other = await schooled("Bella");
    expect((await other("POST", "/api/classes", { name: "les potions" })).body.error).toContain("même nom");
    expect((await me(other)).gold).toBe(5000);
    await expectBalancedLedger();
  });

  it("n'offre pas la présentation d'une classe à un joueur sans la parole", async () => {
    const { boss } = await founded();
    const present = async () => (await boss("POST", "/api/class/presentation", { text: "Bonjour" })).status;
    await db.query("UPDATE class_members SET rights = '{delegate,scribe}'");
    expect(await present()).toBe(204);
    await db.query("UPDATE players SET muted_until = '2030-01-01'");
    expect(await present()).toBe(403);
    const other = await schooled("Bella");
    await db.query("UPDATE players SET muted_until = '2030-01-01'");
    expect((await other("POST", "/api/classes", { name: "Une autre" })).body.error).toContain("retiré la parole");
  });

  it("refuse de quitter l'école à celui qu'une classe accepte au même moment", async () => {
    const { boss, id } = await founded();
    const other = await schooled("Bella");
    await other("POST", `/api/classes/${id}/apply`);
    await db.query("DELETE FROM player_quests");
    await db.query("UPDATE players SET place_id = 'kirvie' WHERE user_id = 2");
    // Holds the acceptance back until the departure waits for it.
    const hold = await db.connect();
    await hold.query("BEGIN");
    await hold.query("DELETE FROM class_applications WHERE user_id = 2");
    await hold.query("INSERT INTO class_members (user_id, class_id, joined_at) VALUES (2, $1, now())", [id]);
    const leaving = other("POST", "/api/school/leave");
    await new Promise((resolve) => setTimeout(resolve, 200));
    await hold.query("COMMIT");
    hold.release();
    expect((await leaving).body.error).toContain("Quittez d'abord votre classe");
    expect(await own(boss)).toMatchObject({ members: [{ username: "Altus" }, { username: "Bella" }] });
  });

  it("refuse les noms, les niveaux et les bourses insuffisants", async () => {
    const call = await schooled("Altus", { gold: 1499 });
    for (const name of ["Quat", "Beaucoup trop long", "<script>", "  a   b "]) expect((await call("POST", "/api/classes", { name })).status).toBe(400);
    expect((await call("POST", "/api/classes", { name: "Les Potions" })).status).toBe(409);
    expect((await call("GET", "/api/classes")).body.classes).toEqual([]);
    for (const [name, options] of [["Bella", { grade: 2 }], ["Carlo", { school: "gu" }]] as const) {
      expect((await (await schooled(name, options))("POST", "/api/classes", { name: "Les Potions" })).status).toBe(409);
    }
  });

  it("accepte une candidature", async () => {
    const { boss, id } = await founded();
    const bella = await schooled("Bella", { grade: 2 });
    expect((await bella("POST", `/api/classes/${id}/apply`)).status).toBe(204);
    expect((await bella("POST", `/api/classes/${id}/apply`)).status).toBe(409);
    expect((await me(bella)).gold).toBe(4600);
    expect((await own(boss)).applicants).toMatchObject([{ username: "Bella", grade: 2 }]);
    expect((await boss("POST", "/api/class/applicants/bella", { accept: true })).status).toBe(204);
    expect((await me(bella)).schoolClass).toEqual({ id, name: "Les Potions" });
    // A plain member does not see the applications and decides nothing.
    expect(await own(bella)).toMatchObject({ rights: [], applicants: null });
    expect((await bella("POST", "/api/class/recruiting", { open: false })).status).toBe(403);
    expect((await bella("POST", "/api/class/presentation", { text: "Bonjour" })).status).toBe(403);
    expect((await bella("DELETE", "/api/class/members/Altus")).status).toBe(403);
    await expectBalancedLedger();
  });

  it("rend les kubors d'une candidature refusée ou annulée, une seule fois", async () => {
    const { boss, id } = await founded();
    const bella = await schooled("Bella");
    await bella("POST", `/api/classes/${id}/apply`);
    await boss("POST", "/api/class/applicants/Bella", { accept: false });
    expect((await bella("GET", "/api/classes")).body.application).toEqual({ id, name: "Les Potions", refused: true });
    expect((await boss("POST", "/api/class/applicants/Bella", { accept: true })).status).toBe(404);
    const answers = await Promise.all([bella("DELETE", "/api/classes/application"), bella("DELETE", "/api/classes/application")]);
    expect(answers.map((a) => a.status).sort()).toEqual([204, 404]);
    expect((await me(bella)).gold).toBe(5000);
    await expectBalancedLedger();
  });

  it("n'accepte que l'école de la classe, le niveau 2 et un recrutement ouvert", async () => {
    const { boss, id } = await founded();
    const apply = async (call: Call) => (await call("POST", `/api/classes/${id}/apply`)).body?.error;
    expect(await apply(await schooled("Bella", { school: "gm" }))).toContain("réservée");
    expect(await apply(await schooled("Carlo", { grade: 1 }))).toContain("niveau 2");
    await boss("POST", "/api/class/recruiting", { open: false });
    expect(await apply(await schooled("Diane"))).toContain("ne recrute pas");
  });

  it("ferme le recrutement pendant la lutte, sauf pour les classes neuves ou trop petites", async () => {
    const { boss, id } = await founded();
    for (const name of ["Bella", "Carlo", "Diane", "Ernest"]) await joined(boss, id, name);
    const late = await schooled("Fanny");
    expect((await late("POST", `/api/classes/${id}/apply`)).status).toBe(204);
    vi.setSystemTime(RACE);
    expect((await own(boss)).recruitingBlocked).toContain("Pendant la lutte");
    expect((await boss("POST", "/api/class/applicants/Fanny", { accept: true })).status).toBe(409);
    await db.query("UPDATE classes SET created_at = $1", [new Date(RACE.getTime() - 47 * 60 * 60 * 1000)]);
    expect((await boss("POST", "/api/class/applicants/Fanny", { accept: true })).status).toBe(204);
  });

  it("s'arrête à vingt membres", async () => {
    const { boss, id } = await founded();
    const late = await schooled("Bella");
    await late("POST", `/api/classes/${id}/apply`);
    await db.query("INSERT INTO users (username, email) SELECT 'xxx' || n, 'x' || n || '@example.org' FROM generate_series(2, $1::int) n", [MAX_MEMBERS]);
    await db.query("INSERT INTO players (user_id, tokens, tokens_refilled_on, school) SELECT id, 0, current_date, 'ap' FROM users WHERE username LIKE 'x%'");
    await db.query("INSERT INTO class_members (user_id, class_id, joined_at) SELECT id, $1, now() FROM users WHERE username LIKE 'x%'", [id]);
    expect((await boss("POST", "/api/class/applicants/Bella", { accept: true })).body.error).toContain("complète");
  });

  it("garde toujours un délégué, et deux au plus", async () => {
    const { boss, id } = await founded();
    const bella = await joined(boss, id, "Bella");
    await joined(boss, id, "Carlo");
    const rights = (name: string, list: string[], call = boss) => call("POST", `/api/class/members/${name}/rights`, { rights: list });
    expect((await rights("Altus", [])).status).toBe(409);
    expect((await boss("POST", "/api/class/leave")).status).toBe(409);
    expect((await rights("Bella", ["hunter", "scribe"])).status).toBe(204);
    expect((await bella("POST", "/api/class/presentation", { text: " Bienvenue ! " })).status).toBe(204);
    expect((await bella("GET", `/api/classes/${id}`)).body.presentation).toBe("Bienvenue !");
    expect((await rights("Bella", ["delegate"], bella)).status).toBe(403);
    expect((await rights("Bella", ["delegate"])).status).toBe(204);
    expect((await rights("Carlo", ["delegate"])).status).toBe(409);
    expect((await rights("Carlo", ["roi"])).status).toBe(400);
    expect((await boss("DELETE", "/api/class/members/Bella")).status).toBe(409);
    expect((await boss("DELETE", "/api/class/members/Carlo")).status).toBe(204);
    expect((await boss("POST", "/api/class/leave")).status).toBe(204);
    expect((await own(bella)).members).toHaveLength(1);
  });

  it("fait attendre sept jours après un départ pendant la lutte seulement", async () => {
    const { boss, id } = await founded();
    const bella = await joined(boss, id, "Bella");
    await bella("POST", "/api/class/leave");
    expect((await bella("GET", `/api/classes/${id}`)).body.applicationBlocked).toBeNull();
    await bella("POST", `/api/classes/${id}/apply`);
    await boss("POST", "/api/class/applicants/Bella", { accept: true });
    vi.setSystemTime(RACE);
    await bella("POST", "/api/class/leave");
    expect((await bella("GET", `/api/classes/${id}`)).body.applicationBlocked).toContain("4 janvier 2027");
    vi.setSystemTime(new Date(RACE.getTime() + 7 * 24 * 60 * 60 * 1000 + 1000));
    expect((await bella("GET", `/api/classes/${id}`)).body.applicationBlocked).toBeNull();
  });

  it("disparaît avec son dernier membre, et libère les candidatures", async () => {
    const { boss, id } = await founded();
    const bella = await schooled("Bella");
    await bella("POST", `/api/classes/${id}/apply`);
    expect((await boss("POST", "/api/class/leave")).status).toBe(204);
    expect((await boss("GET", "/api/class")).status).toBe(404);
    expect((await bella("GET", "/api/classes")).body).toMatchObject({ classes: [], application: { id: null, refused: true } });
    await bella("DELETE", "/api/classes/application");
    expect((await me(bella)).gold).toBe(5000);
  });

  it("remplit le coffre commun sans créer de kubors", async () => {
    const { boss, id } = await founded();
    const bella = await joined(boss, id, "Bella");
    expect((await bella("POST", "/api/class/chest", { gold: 4601 })).status).toBe(409);
    expect((await bella("POST", "/api/class/chest", { gold: -5 })).status).toBe(400);
    await Promise.all([bella("POST", "/api/class/chest", { gold: 600 }), boss("POST", "/api/class/chest", { gold: 500 })]);
    expect((await own(boss)).gold).toBe(1100);
    expect((await me(bella)).gold).toBe(4000);
    await expectBalancedLedger();
  });

  it("retient dans son école celui qui a une classe", async () => {
    const { boss } = await founded();
    await db.query("UPDATE players SET place_id = 'kirvie'");
    await db.query("DELETE FROM player_quests");
    expect((await boss("POST", "/api/school/leave")).body.error).toContain("classe");
    await boss("POST", "/api/class/leave");
    expect((await boss("POST", "/api/school/leave")).status).toBe(200);
  });

  it("nomme un autre délégué quand le compte du premier est supprimé", async () => {
    const { boss, id } = await founded();
    const bella = await joined(boss, id, "Bella");
    await joined(boss, id, "Carlo");
    expect((await boss("DELETE", "/api/me", { password })).status).toBe(204);
    const after = await own(bella);
    expect(after.rights).toEqual(["delegate"]);
    expect(after.members.map((m: { username: string }) => m.username)).toEqual(["Bella", "Carlo"]);
  });
});

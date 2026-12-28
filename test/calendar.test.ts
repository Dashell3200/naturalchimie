import { describe, expect, it } from "vitest";
import { addDays, parisDay, parisHour, parisInstant, parisOffset } from "../source/server/src/core/calendar.ts";
import { nextShift } from "../source/server/src/models/world/keeper.ts";

describe("calendar", () => {
  it("changes day at midnight in Paris, in winter and in summer", () => {
    expect(["2026-12-21T22:59:59Z", "2026-12-21T23:00:00Z", "2026-07-01T21:59:59Z", "2026-07-01T22:00:00Z"].map((d) => parisDay(new Date(d)))).toEqual(["2026-12-21", "2026-12-22", "2026-07-01", "2026-07-02"]);
    expect(parisHour(new Date("2026-12-21T23:30:00Z"))).toBe(0);
  });

  it("knows how far ahead of UTC Paris is, to the second", () => {
    const offsets = ["2026-01-15T12:00:00Z", "2026-03-29T00:59:59Z", "2026-03-29T01:00:00Z", "2026-10-25T00:59:59Z", "2026-10-25T01:00:00Z"].map((d) => parisOffset(new Date(d)));
    expect(offsets).toEqual([60, 60, 120, 120, 60]);
  });

  it("counts days across months and clock changes", () => {
    expect([addDays("2026-02-28", 1), addDays("2027-01-01", -1), addDays("2026-03-28", 2)]).toEqual(["2026-03-01", "2026-12-31", "2026-03-30"]);
  });

  it("finds the instant of an hour, whatever the offset", () => {
    const at = (day: string, hours: number) => parisInstant(day, hours).toISOString();
    expect(at("2026-12-22", 0.5)).toBe("2026-12-21T23:30:00.000Z");
    expect(at("2026-07-02", 0.5)).toBe("2026-07-01T22:30:00.000Z");
    // Clocks move forward on 29 March 2026 and back on 25 October 2026.
    expect([at("2026-03-29", 0.5), at("2026-03-29", 5), at("2026-03-28", 29)]).toEqual(["2026-03-28T23:30:00.000Z", "2026-03-29T03:00:00.000Z", "2026-03-29T03:00:00.000Z"]);
    expect([at("2026-10-25", 0.5), at("2026-10-25", 5), at("2026-10-24", 29)]).toEqual(["2026-10-24T22:30:00.000Z", "2026-10-25T04:00:00.000Z", "2026-10-25T04:00:00.000Z"]);
  });

  it("brings the next cauldron keeper at 5, 11, 17 and 23", () => {
    const next = (date: string) => nextShift(new Date(date)).toISOString();
    expect(next("2026-12-22T01:00:00Z")).toBe("2026-12-22T04:00:00.000Z");
    expect(next("2026-12-22T04:00:00Z")).toBe("2026-12-22T10:00:00.000Z");
    expect(next("2026-12-22T21:59:00Z")).toBe("2026-12-22T22:00:00.000Z");
    expect(next("2026-12-22T22:30:00Z")).toBe("2026-12-23T04:00:00.000Z");
  });
});

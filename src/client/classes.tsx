import type { RaceTime } from "../contract.ts";

/** Date d'une bascule entre lutte et trêve, « samedi 26 décembre ». */
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });

export const RaceBanner = ({ race }: { race: RaceTime }) => (
  <p className="hint">{race.running ? "La lutte des classes est en cours. Elle finit" : "C'est la semaine de trêve. La prochaine lutte des classes commence"} le {day(race.until)} à 0 h 30.</p>
);

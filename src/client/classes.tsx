import type { RaceTime } from "../contract.ts";
import { formatDay } from "./dates.ts";

/** Date of a switch between race and truce, « samedi 26 décembre ». */

export const RaceBanner = ({ race }: { race: RaceTime }) => (
  <p className="hint">{race.running ? "La lutte des classes est en cours. Elle finit" : "C'est la semaine de trêve. La prochaine lutte des classes commence"} le {formatDay(race.until)} à 0 h 30.</p>
);

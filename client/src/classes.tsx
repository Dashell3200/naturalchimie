import type { RaceTime } from "@naturalchimie/common/contract.ts";
import { formatDay } from "./dates.ts";
import { t } from "./i18n.tsx";

/** Date of a switch between race and truce, « samedi 26 décembre ». */

export const RaceBanner = ({ race }: { race: RaceTime }) => (
  <p className="hint">{t(race.running ? "classes.raceRunning" : "classes.raceTruce", { day: formatDay(race.until) })}</p>
);

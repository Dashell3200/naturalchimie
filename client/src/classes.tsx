import type { RaceTime } from "./answers.ts";
import { formatDay } from "./dates.ts";
import { t } from "./i18n.tsx";

export const RaceBanner = ({ race }: { race: RaceTime }) => (
  <p className="hint">{t(race.running ? "classes.raceRunning" : "classes.raceTruce", { day: formatDay(race.until) })}</p>
);

import type { RaceTime } from "../core/answers.ts";
import { formatDay } from "../core/dates.ts";
import { t } from "../core/i18n.tsx";

export const RaceBanner = ({ race }: { race: RaceTime }) => (
  <p className="hint">{t(race.running ? "classes.raceRunning" : "classes.raceTruce", { day: formatDay(race.until) })}</p>
);

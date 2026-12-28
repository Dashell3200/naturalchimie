import { schoolName } from "@naturalchimie/common/names.ts";
import { useState } from "react";
import { MAX_USERNAME } from "@naturalchimie/common/limits.ts";
import { SCHOOLS } from "@naturalchimie/common/schools.ts";
import { useApi } from "../core/api.ts";
import type { Rankings } from "../core/answers.ts";
import { PlayerLink } from "../components/community.tsx";
import { dateOf } from "../core/dates.ts";
import { ScoreDigits } from "../components/Digits.tsx";
import { t, told } from "../core/i18n.tsx";
import { navigate } from "../core/router.tsx";

const PERIODS = [
  { id: "week", name: t("player.thisWeek"), title: t("player.thisWeekHint") },
  { id: "ever", name: t("player.allTime"), title: t("player.allTimeHint") },
];
const GROUPS = [{ id: "contacts", name: t("player.myContacts") }, { id: "school", name: t("player.mySchool") }, { id: "all", name: t("player.everyone") }];

/** All the kingdom's rankings, one place at a time. */
export function RankingsPage({ place }: { place: string }) {
  const [period, setPeriod] = useState("week");
  const [among, setAmong] = useState("all");
  /** With no page requested, you land on the one of the searched player. */
  const [page, setPage] = useState<number>();
  const [search, setSearch] = useState("");
  const { data, error } = useApi<Rankings>(`/api/rankings?${new URLSearchParams({ place, period, among, ...(page && { page: String(page) }), ...(search && { search }) })}`);
  const tab = (list: { id: string; name: string; title?: string }[], value: string, set: (id: string) => void) =>
    list.map((item) => <button key={item.id} aria-pressed={item.id === value} title={item.title} onClick={() => { set(item.id); setPage(undefined); }}>{item.name}</button>);
  return (
    <div className="scores-page">
      <h2>{t("player.rankings")}</h2>
      <p>{t("player.rankingsIntro")}</p>
      <form className="score-form" onSubmit={(event) => { event.preventDefault(); setPage(undefined); setSearch(String(new FormData(event.currentTarget).get("search")).trim()); }}>
        <label>{t("player.placeLabel")}{" "}
          <select key={data ? "ready" : "waiting"} value={place} onChange={(e) => navigate(`/journal/classement/${e.target.value}`, { replace: true })}>
            <option value="partout">{t("player.everywhere")}</option>
            {SCHOOLS.map((id) => (
              <optgroup key={id} label={told(schoolName(id))}>{data?.places.filter((p) => p.school === id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
            ))}
          </select>
        </label>
        <label>{t("player.searchPlayer")}{" "}<input name="search" type="search" maxLength={MAX_USERNAME} autoComplete="off" /></label>
      </form>
      <div className="score-tabs">
        <div className="periods">{tab(PERIODS, period, setPeriod)}</div>
        <div className="groups">{tab(GROUPS, among, setAmong)}</div>
        <div className="score-table" aria-live="polite">
          {error && <p role="alert">{error}</p>}
          {data?.missing && <p>{t("player.noScoreYet", { name: data.missing })}</p>}
          {data && !data.scores.length && !data.missing && <p>{t("common.noScore")}</p>}
          {data && data.scores.length > 0 && (
            <table>
              <thead><tr><th>{t("player.columnPosition")}</th><th>{t("player.columnName")}</th><th>{t("player.columnScore")}</th><th>{t("player.columnPlace")}</th></tr></thead>
              <tbody>
                {data.scores.map((s) => (
                  <tr key={s.position} className={s.highlight ? "mine" : undefined}>
                    <td>{s.position}</td>
                    <td><span className="scorer"><img src={`/smileys/${s.school}Small.gif`} alt="" title={t("common.schoolName", { school: told(schoolName(s.school)) })} /> <PlayerLink name={s.username} /></span></td>
                    <td title={t("player.achievedOn", { date: dateOf(s.at) })}><ScoreDigits value={s.score} /></td>
                    <td>{s.place}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {data && data.pages > 1 && (
            <nav className="score-pager" aria-label={t("common.pages")}>
              <button disabled={data.page <= 1} onClick={() => setPage(1)} aria-label={t("player.firstPage")}>«</button>
              <button disabled={data.page <= 1} onClick={() => setPage(data.page - 1)} aria-label={t("common.previousPage")}>‹</button>
              <span>{t("player.pageOf", { page: data.page, pages: data.pages })}</span>
              <button disabled={data.page >= data.pages} onClick={() => setPage(data.page + 1)} aria-label={t("common.nextPage")}>›</button>
              <button disabled={data.page >= data.pages} onClick={() => setPage(data.pages)} aria-label={t("player.lastPage")}>»</button>
            </nav>
          )}
        </div>
      </div>
    </div>
  );
}

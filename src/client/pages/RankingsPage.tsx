import { useState } from "react";
import { MAX_USERNAME } from "../../limits.ts";
import { SCHOOLS } from "../../schoolNames.ts";
import { useApi } from "../api.ts";
import type { Rankings } from "../../contract.ts";
import { PlayerLink } from "../community.tsx";
import { dateOf } from "../dates.ts";
import { ScoreDigits } from "../Digits.tsx";
import { navigate } from "../router.tsx";

const PERIODS = [
  { id: "week", name: "Cette semaine", title: "Le classement de la semaine, remis à zéro chaque lundi matin à minuit." },
  { id: "ever", name: "Permanent", title: "Les meilleures alchimies du royaume !" },
];
const GROUPS = [{ id: "contacts", name: "Mes contacts" }, { id: "school", name: "Mon école" }, { id: "all", name: "Tout le monde" }];

/** All the kingdom's rankings, one place at a time. */
export function RankingsPage({ place }: { place: string }) {
  const [period, setPeriod] = useState("week");
  const [among, setAmong] = useState("all");
  /** With no page requested, you land on the one of the searched player. */
  const [page, setPage] = useState<number>();
  const [search, setSearch] = useState("");
  const { data, error } = useApi<Rankings>(`/api/rankings?${new URLSearchParams({ place, period, among, ...(page && { page: String(page) }), ...(search && { search }) })}`);
  const tab = (list: { id: string; name: string; title?: string }[], value: string, set: (id: string) => void) =>
    list.map((t) => <button key={t.id} aria-pressed={t.id === value} title={t.title} onClick={() => { set(t.id); setPage(undefined); }}>{t.name}</button>);
  return (
    <div className="scores-page">
      <h2>Classements</h2>
      <p>Retrouvez sur cette page tous les classements du royaume !</p>
      <form className="score-form" onSubmit={(event) => { event.preventDefault(); setPage(undefined); setSearch(String(new FormData(event.currentTarget).get("search")).trim()); }}>
        <label>Lieu :{" "}
          <select key={data ? "ready" : "waiting"} value={place} onChange={(e) => navigate(`/journal/classement/${e.target.value}`, { replace: true })}>
            <option value="partout">Partout</option>
            {Object.entries(SCHOOLS).map(([id, name]) => (
              <optgroup key={id} label={name}>{data?.places.filter((p) => p.school === id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
            ))}
          </select>
        </label>
        <label>Chercher un alchimiste : <input name="search" type="search" maxLength={MAX_USERNAME} autoComplete="off" /></label>
      </form>
      <div className="score-tabs">
        <div className="periods">{tab(PERIODS, period, setPeriod)}</div>
        <div className="groups">{tab(GROUPS, among, setAmong)}</div>
        <div className="score-table" aria-live="polite">
          {error && <p role="alert">{error}</p>}
          {data?.missing && <p>{data.missing} n'a pas encore de score dans ce classement.</p>}
          {data && !data.scores.length && !data.missing && <p>Aucun score pour l'instant.</p>}
          {data && data.scores.length > 0 && (
            <table>
              <thead><tr><th>position</th><th>nom</th><th>score</th><th>lieu</th></tr></thead>
              <tbody>
                {data.scores.map((s) => (
                  <tr key={s.position} className={s.highlight ? "mine" : undefined}>
                    <td>{s.position}</td>
                    <td><span className="scorer"><img src={`/smileys/${s.school}Small.gif`} alt="" title={`École ${SCHOOLS[s.school]}`} /> <PlayerLink name={s.username} /></span></td>
                    <td title={`Réalisé le ${dateOf(s.at)}`}><ScoreDigits value={s.score} /></td>
                    <td>{s.place}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {data && data.pages > 1 && (
            <nav className="score-pager" aria-label="Pages">
              <button disabled={data.page <= 1} onClick={() => setPage(1)} aria-label="Première page">«</button>
              <button disabled={data.page <= 1} onClick={() => setPage(data.page - 1)} aria-label="Page précédente">‹</button>
              <span>Page {data.page} / {data.pages}</span>
              <button disabled={data.page >= data.pages} onClick={() => setPage(data.page + 1)} aria-label="Page suivante">›</button>
              <button disabled={data.page >= data.pages} onClick={() => setPage(data.pages)} aria-label="Dernière page">»</button>
            </nav>
          )}
        </div>
      </div>
    </div>
  );
}

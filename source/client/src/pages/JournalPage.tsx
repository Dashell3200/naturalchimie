import type { ReactNode } from "react";
import { SEASON_DATES } from "@naturalchimie/common/seasonDates.ts";
import { useApi } from "../core/api.ts";
import type { Me, News } from "../core/answers.ts";
import { PlayerLink } from "../components/community.tsx";
import { formatDay, formatFullDay, formatYearly } from "../core/dates.ts";
import { ScoreDigits } from "../components/Digits.tsx";
import { t, T, type TextId } from "../core/i18n.tsx";
import { ItemIcon } from "../components/items.tsx";
import { Inline } from "../components/Markup.tsx";
import { CupGraph } from "../components/CupGraph.tsx";
import { MiniMap } from "../components/MiniMap.tsx";
import { useAct, LoadingPage } from "../core/requests.tsx";
import { BackToGame, Link } from "../core/router.tsx";
import { Ranking as RaceRanking } from "./ClassRace.tsx";
import { RankingsPage } from "./RankingsPage.tsx";
import { ChristmasPhoto } from "./PhotosPage.tsx";


const TABS: { id: string; name: TextId }[] = [
  { id: "une", name: "community.tabFront" },
  { id: "nouveautes", name: "community.tabNovelties" },
  { id: "classement", name: "community.tabRanking" },
  { id: "coupe", name: "common.schoolCup" },
  { id: "lutte", name: "community.tabRace" },
];

/** The Guildian Express: one edition per day, the same for everyone. `detail`: day of a back issue, or place of a ranking. */
export function JournalPage({ me, tab, detail }: { me: Me; tab: string; detail: string }) {
  const day = tab === "une" && detail ? `?day=${detail}` : "";
  const { data: news, error, reload } = useApi<News>(`/api/news${day}`);
  const { act, busy, error: actError } = useAct(reload);
  const pages: Record<string, (news: News) => ReactNode> = {
    nouveautes: (news) => <Novelties news={news} />,
    classement: () => <RankingsPage place={detail || "partout"} />,
    coupe: (news) => <Cup news={news} />,
    lutte: () => <div className="express-wide express-race"><RaceRanking /></div>,
    archives: (news) => <Archives days={news.archives} />,
  };
  if (!news) return <LoadingPage error={error} />;
  const remove = (id: number) => me.moderator && (
    <button className="link" disabled={busy} onClick={() => confirm(t("community.removeTextConfirm")) && act("DELETE", `/api/press/${id}`)}>{t("community.removeText")}</button>
  );
  return (
    <>
      <section className="express">
        <div className="express-head">
          <h1 className="sr-only">{t("community.journalName")}</h1>
          <p className="edition">{formatFullDay(news.day)}</p>
          <p className="express-cup"><b>{t("common.schoolCup")}</b><MiniMap place={news.cup.place.id} position={news.cup.place.position} /><Link href="/journal/coupe">{news.cup.place.name}</Link></p>
          <nav aria-label={t("community.journalSections")}>
            {TABS.map(({ id, name }) => <span key={id}><Link href={id === "une" ? "/journal" : `/journal/${id}`} aria-current={id === tab ? "page" : undefined}>{t(name)}</Link> - </span>)}
            <Link href="/journal/archives" aria-current={tab === "archives" ? "page" : undefined}>{t("community.archives")}</Link> - <Link href="/redaction">{t("community.editorial")}</Link>
          </nav>
        </div>
        {actError && <p role="alert" className="express-error">{actError}</p>}
        {!news.today && <p className="old-edition">{t("community.oldEdition")} <Link href="/journal">{t("community.readToday")}</Link></p>}
        {pages[tab]?.(news) ?? <FrontPage news={news} remove={remove} />}
        <p className="express-foot">Guildian Express Publication</p>
      </section>
      <BackToGame />
    </>
  );
}

function Article({ title, rubric, date, image, children }: { title: string; rubric: string; date?: string; image?: ReactNode; children: ReactNode }) {
  return (
    <article>
      <h2>{title}</h2>
      <p className="nfo">{date && <span>{date}</span>}<b>{rubric}</b></p>
      {image && <div className="news-image">{image}</div>}
      {children}
    </article>
  );
}

function FrontPage({ news: { article, photo, zoom, recipe, boards, ads, balls, barter }, remove }: { news: News; remove: (id: number) => ReactNode }) {
  return (
    <div className="express-page">
      <div>
        {article && (
          <Article title={article.title} rubric={article.rubric} date={formatDay(article.publishedOn)}>
            <p className="presentation">{article.body}</p>
            <p className="signed"><T id="community.signedBy" values={{ author: <PlayerLink name={article.author} /> }} /> {remove(article.id)}</p>
          </Article>
        )}
        {photo && (
          <Article title={t("community.photoTitle")} rubric={t("community.photoRubric")}>
            <ChristmasPhoto avatar={photo.avatar} alt={t("community.photoAlt", { name: photo.username })} />
            <p><T id="community.photoWinner" values={{ player: <PlayerLink name={photo.username} />, tokens: photo.tokens, snowballs: photo.snowballs }} /></p>
            <p><T id="community.photoInvitation" values={{ date: formatYearly(SEASON_DATES.xmas.to) }} /></p>
          </Article>
        )}
        <Article title={zoom.title} rubric={t("community.didYouKnow")} image={<ItemIcon id={zoom.item} label={false} />}>
          <p className="presentation">{zoom.text}</p>
        </Article>
        <Article title={recipe.name} rubric={t("community.recipeOfTheDay")}>
          <p><strong>{recipe.category}</strong></p>
          <p>{recipe.description}</p>
          {recipe.flavor && recipe.flavor !== recipe.description && <p><em>{recipe.flavor}</em></p>}
        </Article>
      </div>
      <div className="briefs">
        <h3>{t("community.bestScores")}</h3>
        <ul className="glory">
          {boards.map(({ name, place, scores: [best] }) => (
            <li key={name} title={place ?? undefined}>
              <b>{name}</b>
              {best ? <Score {...best} /> : <span>{t("community.noScoreThisWeek")}</span>}
            </li>
          ))}
        </ul>
        <h3>{t("common.classifieds")}</h3>
        <section>
          <h4>{t("community.byBarter")}</h4>
          <p>{t("community.barterWaiting")}<br /><T id="community.barterPlace" values={{ place: barter.name }} /></p>
        </section>
        {balls && <section><h4>{t("community.byPeddler")}</h4><p><T id="community.ballsPlace" values={{ place: balls }} /></p></section>}
        {ads.map((ad) => (
          <section key={ad.id}>
            <h4>
              {ad.className
                ? <T id="community.adAuthorClass" values={{ author: <PlayerLink name={ad.author} />, className: ad.className }} />
                : <T id="community.signedBy" values={{ author: <PlayerLink name={ad.author} /> }} />}
            </h4>
            <p className="presentation">{ad.body}</p>
            {remove(ad.id)}
          </section>
        ))}
        <p className="signed"><Link href="/redaction">{t("community.writeInJournal")}</Link></p>
      </div>
    </div>
  );
}

function Cup({ news: { cup, pastCups } }: { news: News }) {
  return (
    <div className="express-wide">
      <Article title={t("community.cupArticle")} rubric={cup.place.name}>
        <p>
          <T id="community.cupThisWeek" values={{ place: cup.place.name, date: formatDay(cup.until) }} />{" "}
          {cup.blocked ?? (cup.mine === null ? t("community.cupNotPlayed") : t("community.cupMine", { score: cup.mine }))}
        </p>
      </Article>
      <CupGraph cup={cup} />
      <div className="trophies">
        {cup.trophies.map((trophy) => (
          <section key={trophy.id}>
            <h3>{trophy.name}</h3>
            <p>{t("community.trophyRule", { rule: trophy.rule, perk: trophy.perk })}</p>
            <ol className="glory">{trophy.schools.map((s) => <li key={s.school}><span className="scorer"><img src={`/smileys/${s.school}Small.gif`} alt="" /> {s.name} <ScoreDigits value={s.points} /></span></li>)}</ol>
            <p>{trophy.holder ? <T id="community.trophyHolder" values={{ holder: trophy.holder }} /> : t("community.trophyFree")}</p>
          </section>
        ))}
      </div>
      {cup.top.length > 0 && <Ranking title={t("community.cupTop")} scores={cup.top} />}
      {pastCups.length > 0 && (
        <Article title={t("community.pastCups")} rubric={t("community.archives")}>
          <table className="past-cups">
            <thead><tr><th>{t("community.weekEnded")}</th><th>{t("common.place")}</th>{pastCups[0].winners.map((w) => <th key={w.trophy}>{w.trophy}</th>)}</tr></thead>
            <tbody>{pastCups.map((c) => <tr key={c.day}><td>{formatDay(c.day)}</td><td>{c.place}</td>{c.winners.map((w) => <td key={w.trophy}>{w.school ?? t("community.noWinner")}</td>)}</tr>)}</tbody>
          </table>
        </Article>
      )}
    </div>
  );
}

const Novelties = ({ news: { news, boards } }: { news: News }) => (
  <div className="express-wide">
    {news.length === 0 && <Article title={t("community.nothingNew")} rubric={t("community.tabNovelties")}><p>{t("community.nothingNewText")}</p></Article>}
    {news.map((n) => <Article key={n.title + n.day} title={n.title} rubric={t("community.tabNovelties")} date={formatDay(n.day)}><p><Inline text={n.text} /></p></Article>)}
    <Article title={t("community.weekBest")} rubric={t("community.tabNovelties")}><p>{t("community.weekBestText")}</p></Article>
    <div className="rankings">{boards.map((b) => <Ranking key={b.name} title={b.place ? t("community.boardAtPlace", { name: b.name, place: b.place }) : b.name} scores={b.scores} />)}</div>
  </div>
);

const Archives = ({ days }: { days: string[] }) => (
  <div className="express-wide">
    <Article title={t("common.journalArchives")} rubric="Guildian Express">
      <ul className="old-editions">{days.map((day) => <li key={day}><Link href={`/journal/une/${day}`}>{formatFullDay(day)}</Link></li>)}</ul>
    </Article>
  </div>
);

type ScoreLine = { username: string; score: number; school: string };
const Score = ({ username, score, school }: ScoreLine) => (
  <span className="scorer"><img src={`/smileys/${school}Small.gif`} alt="" /> <PlayerLink name={username} /> <ScoreDigits value={score} /></span>
);
const Ranking = ({ title, scores }: { title: string; scores: ScoreLine[] }) => (
  <section className="ranking">
    <h3>{title}</h3>
    {scores.length ? <ol className="glory">{scores.map((s) => <li key={s.username}><Score {...s} /></li>)}</ol> : <p>{t("common.noScore")}</p>}
  </section>
);

import type { ReactNode } from "react";
import { useApi, type Me, type News } from "../api.ts";
import { PlayerLink, useAct } from "../community.tsx";
import { ScoreDigits } from "../Digits.tsx";
import { formatNumber, ItemIcon } from "../items.tsx";
import { BackToGame, Link } from "../router.tsx";
import { ChristmasPhoto } from "./PhotosPage.tsx";

const longDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const editionDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

const TABS = [
  { id: "", name: "Une" },
  { id: "classement", name: "Classement" },
  { id: "coupe", name: "Coupe des écoles" },
];

/** Le Guildian Express : une édition par jour, la même pour tous. */
export function JournalPage({ me, tab }: { me: Me; tab: string }) {
  const { data: news, error, reload } = useApi<News>("/api/news");
  const { act, busy, error: actError } = useAct(reload);
  if (!news) return <section className="page"><p role={error ? "alert" : undefined}>{error || "Chargement…"}</p></section>;
  const remove = (id: number) => me.moderator && (
    <button className="link" disabled={busy} onClick={() => confirm("Retirer ce texte du journal ?") && act("DELETE", `/api/press/${id}`)}>Retirer</button>
  );
  return (
    <>
      <section className="express">
        <div className="express-head">
          <h1 className="sr-only">Le Guildian Express</h1>
          <p className="edition">{editionDay(news.day)}</p>
          <p className="express-cup"><b>Coupe des écoles</b><Link href="/journal/coupe">{news.cup.place.name}</Link></p>
          <nav aria-label="Rubriques du journal">
            {TABS.map(({ id, name }) => <span key={id}><Link href={id ? `/journal/${id}` : "/journal"} aria-current={id === tab ? "page" : undefined}>{name}</Link> - </span>)}
            <Link href="/classes">Lutte des classes</Link> - <Link href="/redaction">Rédaction</Link>
          </nav>
        </div>
        {actError && <p role="alert" className="express-error">{actError}</p>}
        {tab === "coupe" ? <Cup news={news} /> : tab === "classement" ? <Boards news={news} /> : <FrontPage news={news} remove={remove} />}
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

function FrontPage({ news: { article, photo, zoom, recipe, boards, ads, balls, troc }, remove }: { news: News; remove: (id: number) => ReactNode }) {
  return (
    <div className="express-page">
      <div>
        {article && (
          <Article title={article.title} rubric={article.rubric} date={longDay(article.publishedOn)}>
            <p className="presentation">{article.body}</p>
            <p className="signed">Par <PlayerLink name={article.author} /> {remove(article.id)}</p>
          </Article>
        )}
        {photo && (
          <Article title="La photo de Noël du jour !" rubric="Poum Noël">
            <ChristmasPhoto avatar={photo.avatar} alt={`Photo de Noël de ${photo.username}`} />
            <p>Aujourd'hui, <strong><PlayerLink name={photo.username} /></strong> voit sa photo sélectionnée et remporte <strong>{photo.tokens} pyrams et {photo.snowballs} boules de neige pour mitrailler ses amis !</strong></p>
            <p>Rendez-vous à <strong>Vostok</strong>, la <em>cabane du Poum Noël</em> vous y attend ! Chaque alchimiste du royaume peut recevoir un cadeau surprise et une photo souvenir. Chaque jour jusqu'au 4 janvier, le Guildian Express sélectionne une photo.</p>
          </Article>
        )}
        <Article title={zoom.title} rubric="Le saviez-vous ?" image={<ItemIcon id={zoom.item} label={false} />}>
          <p className="presentation">{zoom.text}</p>
        </Article>
        <Article title={recipe.name} rubric="Un jour, une recette">
          <p><strong>{recipe.category}</strong></p>
          <p>{recipe.description}</p>
          {recipe.flavor && recipe.flavor !== recipe.description && <p><em>{recipe.flavor}</em></p>}
        </Article>
      </div>
      <div className="briefs">
        <h3>Meilleurs scores</h3>
        <ul className="glory">
          {boards.map(({ name, place, scores: [best] }) => (
            <li key={name} title={place ?? undefined}>
              <b>{name}</b>
              {best ? <Score {...best} /> : <span>Aucun score cette semaine</span>}
            </li>
          ))}
        </ul>
        <h3>Petites annonces</h3>
        <section>
          <h4>Par le Troc Trotteur</h4>
          <p>Le Troc Trotteur vous attend pour échanger vos éléments !<br />Aujourd'hui, sa boutique est ici : <strong>{troc.name}.</strong></p>
        </section>
        {balls && <section><h4>Par un marchand ambulant</h4><p>Aujourd'hui, les boules de Noël sont cachées là : <strong>{balls} !</strong></p></section>}
        {ads.map((ad) => (
          <section key={ad.id}>
            <h4>Par <PlayerLink name={ad.author} />{ad.className && `, classe ${ad.className}`}</h4>
            <p className="presentation">{ad.body}</p>
            {remove(ad.id)}
          </section>
        ))}
        <p className="signed"><Link href="/redaction">Écrire dans le journal</Link></p>
      </div>
    </div>
  );
}

function Cup({ news: { cup } }: { news: News }) {
  return (
    <div className="express-wide">
      <Article title="La coupe des écoles" rubric={cup.place.name}>
        <p>
          Cette semaine, la coupe se joue à <strong>{cup.place.name}</strong>. Seul votre meilleur score compte, jusqu'au {longDay(cup.until)}, à minuit.{" "}
          {cup.blocked ?? (cup.mine === null ? "Vous n'avez pas encore joué pour votre école." : `Votre meilleur score : ${formatNumber(cup.mine)} points.`)}
        </p>
      </Article>
      <div className="trophies">
        {cup.trophies.map((t) => (
          <section key={t.id}>
            <h3>{t.name}</h3>
            <p>{t.rule}. L'école gagnante profite la semaine suivante de cet avantage : {t.perk}.</p>
            <ol className="glory">{t.schools.map((s) => <li key={s.school}><span className="scorer"><img src={`/smileys/${s.school}Small.gif`} alt="" /> {s.name} <ScoreDigits value={s.points} /></span></li>)}</ol>
            <p>{t.holder ? <>Détenue par <strong>{t.holder}</strong>.</> : "Personne ne la détient."}</p>
          </section>
        ))}
      </div>
      {cup.top.length > 0 && <Ranking title="Les meilleurs de la coupe" scores={cup.top} />}
    </div>
  );
}

const Boards = ({ news: { boards } }: { news: News }) => (
  <div className="express-wide">
    <Article title="Meilleurs scores de la semaine" rubric="Classement"><p>Un classement pour chaque façon de jouer. Tout repart de zéro chaque semaine.</p></Article>
    <div className="rankings">{boards.map((b) => <Ranking key={b.name} title={b.place ? `${b.name}, ${b.place}` : b.name} scores={b.scores} />)}</div>
  </div>
);

type ScoreLine = { username: string; score: number; school: string };
const Score = ({ username, score, school }: ScoreLine) => (
  <span className="scorer"><img src={`/smileys/${school}Small.gif`} alt="" /> <PlayerLink name={username} /> <ScoreDigits value={score} /></span>
);
const Ranking = ({ title, scores }: { title: string; scores: ScoreLine[] }) => (
  <section className="ranking">
    <h3>{title}</h3>
    {scores.length ? <ol className="glory">{scores.map((s) => <li key={s.username}><Score {...s} /></li>)}</ol> : <p>Aucun score pour l'instant.</p>}
  </section>
);

import { useApi, type Me, type News } from "../api.ts";
import { PlayerLink, useAct } from "../community.tsx";
import { formatNumber, ItemIcon } from "../items.tsx";
import { Link } from "../router.tsx";
import { ChristmasPhoto } from "./PhotosPage.tsx";

const longDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });

/** Le Guildian Express : une édition par jour, la même pour tous. */
export function JournalPage({ me }: { me: Me }) {
  const { data: news, error, reload } = useApi<News>("/api/news");
  const { act, busy, error: actError } = useAct(reload);
  if (!news) return <section className="page"><p role={error ? "alert" : undefined}>{error || "Chargement…"}</p></section>;
  const { article, ads, cup, zoom, recipe, photo } = news;
  const remove = (id: number) => me.moderator && (
    <button className="link" disabled={busy} onClick={() => confirm("Retirer ce texte du journal ?") && act("DELETE", `/api/press/${id}`)}>Retirer</button>
  );
  return (
    <section className="page wide journal">
      <div className="masthead">
        <h1>Le Guildian Express</h1>
        <p>Édition du {longDay(news.day)}</p>
      </div>

      {actError && <p role="alert">{actError}</p>}

      {article && (
        <article>
          <p><small>{article.rubric}</small></p>
          <h2>{article.title}</h2>
          <p className="presentation">{article.body}</p>
          <p><small>Par <PlayerLink name={article.author} />, le {longDay(article.publishedOn)}</small> {remove(article.id)}</p>
        </article>
      )}

      {photo && (
        <article className="christmas">
          <h2>La photo de Noël du jour !</h2>
          <ChristmasPhoto avatar={photo.avatar} alt={`Photo de Noël de ${photo.username}`} />
          <p>Aujourd'hui, <strong><PlayerLink name={photo.username} /></strong> voit sa photo sélectionnée et remporte <strong>{photo.tokens} pyrams et {photo.snowballs} boules de neige pour mitrailler ses amis !</strong></p>
          <p>Rendez-vous à <strong>Vostok</strong>, la <em>cabane du Poum Noël</em> vous y attend ! Chaque alchimiste du royaume peut recevoir un cadeau surprise et une photo souvenir. Chaque jour jusqu'au 4 janvier, le Guildian Express sélectionne une photo.</p>
        </article>
      )}

      <article className="lead">
        <h2>Coupe des écoles</h2>
        <p>
          Cette semaine, la coupe se joue à <strong>{cup.place.name}</strong>. Seul votre meilleur score compte, jusqu'au {longDay(cup.until)}, à minuit.{" "}
          {cup.blocked ?? (cup.mine === null ? "Vous n'avez pas encore joué pour votre école." : `Votre meilleur score : ${formatNumber(cup.mine)} points.`)}
        </p>
        <div className="trophies">
          {cup.trophies.map((t) => (
            <section key={t.id}>
              <h3>{t.name}</h3>
              <p>{t.rule}. L'école gagnante profite la semaine suivante de cet avantage : {t.perk}.</p>
              <ol>
                {t.schools.map((s) => <li key={s.school}><span className={`school-mark school-${s.school}`} aria-hidden="true" /> {s.name} <b>{formatNumber(s.points)}</b></li>)}
              </ol>
              <p className="holder">{t.holder ? <>Détenue par <strong>{t.holder}</strong></> : "Personne ne la détient."}</p>
            </section>
          ))}
        </div>
        {cup.top.length > 0 && (
          <>
            <h3>Les meilleurs de la coupe</h3>
            <Scores scores={cup.top} />
          </>
        )}
      </article>

      <div className="columns">
        <article>
          <h2>Meilleurs scores de la semaine</h2>
          {news.boards.map((b) => (
            <section key={b.place}>
              <h3>{b.place ?? "Dans tout le royaume"}</h3>
              {b.scores.length ? <Scores scores={b.scores} /> : <p>Aucun score pour l'instant.</p>}
            </section>
          ))}
        </article>
        <div>
          <article>
            <h2>Petites annonces</h2>
            {news.balls && <section><p>Aujourd'hui, les boules de Noël sont cachées là : <strong>{news.balls} !</strong></p><p><small>Marchand ambulant</small></p></section>}
            {ads.length === 0 && !news.balls && <p>Aucune annonce aujourd'hui.</p>}
            {ads.map((ad) => (
              <section key={ad.id}>
                <p className="presentation">{ad.body}</p>
                <p><small><PlayerLink name={ad.author} />{ad.className && `, classe ${ad.className}`}</small> {remove(ad.id)}</p>
              </section>
            ))}
            <p><Link href="/redaction">Écrire un article ou une annonce</Link></p>
          </article>
          <article>
            <h2>Le Troc Trotteur</h2>
            <p>Aujourd'hui, il s'est arrêté ici : <strong>{news.troc.name}</strong>. Il échange des éléments contre d'autres, et repart cette nuit.</p>
          </article>
          <article>
            <h2>Le saviez-vous ?</h2>
            <h3><ItemIcon id={zoom.item} label={false} /> {zoom.title}</h3>
            <p>{zoom.text}</p>
          </article>
          <article>
            <h2>Un jour, une recette</h2>
            <h3>{recipe.name}</h3>
            <p><small>{recipe.category}</small></p>
            <p>{recipe.description}</p>
            {recipe.flavor && recipe.flavor !== recipe.description && <p><em>{recipe.flavor}</em></p>}
          </article>
        </div>
      </div>
      <p><Link href="/royaume">Retour au royaume</Link></p>
    </section>
  );
}

const Scores = ({ scores }: { scores: { username: string; score: number; school?: string }[] }) => (
  <ol>
    {scores.map((s) => (
      <li key={s.username}>
        {s.school && <span className={`school-mark school-${s.school}`} aria-hidden="true" />} <Link href={`/joueur/${encodeURIComponent(s.username)}`}>{s.username}</Link> <b>{formatNumber(s.score)}</b>
      </li>
    ))}
  </ol>
);

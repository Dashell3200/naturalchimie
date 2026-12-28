import { useState, type FormEvent } from "react";
import { AD_PRICES, adPrice, ARTICLE_RUBRICS, MAX_AD, MAX_ARTICLE, MAX_ARTICLE_TITLE, MAX_SUBMITTED } from "../../community.ts";
import { useApi } from "../api.ts";
import type { Me, PressItem } from "../../contract.ts";
import { useAct } from "../community.tsx";
import { formatNumber, plural } from "../items.tsx";
import { Link } from "../router.tsx";

const STATUS: Record<PressItem["status"], string> = { draft: "Brouillon", submitted: "Lu par le comité", accepted: "Accepté, en attente de parution", refused: "Refusé", published: "Paru" };
const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("fr-FR", { dateStyle: "long" });

/** Textes du joueur pour le journal, ou annonces de sa classe. */
export function PressPage({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  return (
    <section className="page">
      <h1>Écrire pour le journal</h1>
      <p>
        Le Guildian Express publie vos articles et vos petites annonces, après lecture par le comité de publication. Un article paraît à la une chaque jour.{" "}
        <Link href="/journal">Lire le journal</Link>
      </p>
      <Press gold={me.gold} forClass={false} refresh={refresh} />
    </section>
  );
}

export function Press({ gold, forClass, refresh }: { gold: number; forClass: boolean; refresh: () => Promise<void> }) {
  const { data, error: loadError, reload } = useApi<PressItem[]>("/api/press");
  const { act, busy, error } = useAct(() => Promise.all([reload(), refresh()]));
  // Texte ouvert : un ancien, ou un nouveau.
  const [edited, setEdited] = useState<PressItem | PressItem["kind"] | null>(null);
  if (!data) return <p role={loadError ? "alert" : undefined}>{loadError || "Chargement…"}</p>;

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { rubric, days, title, body } = Object.fromEntries(new FormData(event.currentTarget));
    const isNew = typeof edited === "string";
    const kind = isNew ? edited : edited!.kind;
    const draft = kind === "article" ? { kind, rubric: Number(rubric), title, body } : { kind, days: Number(days), body, ...(forClass && { forClass }) };
    if (await act("POST", isNew ? "/api/press" : `/api/press/${edited!.id}`, draft)) setEdited(null);
  };
  const submit = (item: PressItem) => {
    const price = item.kind === "ad" ? adPrice(item.days!)! : 0;
    if (!price || confirm(`Cette annonce coûte ${formatNumber(price)} kubors, rendus si elle est refusée. L'envoyer ?`)) void act("POST", `/api/press/${item.id}/submit`);
  };
  const items = data.filter((item) => item.forClass === forClass);
  return (
    <>
      {edited ? (
        <Editor key={typeof edited === "string" ? edited : edited.id} item={edited} busy={busy} onSubmit={save} onCancel={() => setEdited(null)} />
      ) : (
        <p className="actions">
          {!forClass && <button className="primary" onClick={() => setEdited("article")}>Écrire un article</button>}
          <button className="primary" onClick={() => setEdited("ad")}>Écrire une petite annonce</button>
        </p>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      <p className="hint">Le comité lit au plus {MAX_SUBMITTED} articles et {MAX_SUBMITTED} annonces de vous à la fois. {forClass ? "Le coffre de la classe paie ses annonces" : "Vous payez vos annonces"} : {formatNumber(gold)} kubors disponibles.</p>
      {items.length === 0 ? <p>{forClass ? "Aucune annonce pour l'instant." : "Vous n'avez encore rien écrit."}</p> : (
        <ul className="topics press">
          {items.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.kind === "article" ? item.title : `Petite annonce, ${plural(item.days!, "jour")}`}</strong>
                <p className="presentation">{item.kind === "ad" ? item.body : ARTICLE_RUBRICS[item.rubric!]}</p>
                <p className="hint">{STATUS[item.status]}{item.publishedOn && ` le ${shortDay(item.publishedOn)}`}{item.status === "refused" && item.refusal && ` : ${item.refusal}`}</p>
              </div>
              <p className="tools">
                {item.status === "draft" && <button disabled={busy} onClick={() => submit(item)}>Proposer</button>}
                {(item.status === "draft" || item.status === "refused") && <button className="link" onClick={() => setEdited(item)}>{item.status === "refused" ? "Corriger" : "Modifier"}</button>}
                <button className="link" disabled={busy} onClick={() => confirm("Supprimer ce texte ?") && act("DELETE", `/api/press/${item.id}`)}>Supprimer</button>
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Editor({ item, busy, onSubmit, onCancel }: { item: PressItem | PressItem["kind"]; busy: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onCancel: () => void }) {
  const old = typeof item === "string" ? null : item;
  const isArticle = (old?.kind ?? item) === "article";
  return (
    <form className="page writer" onSubmit={onSubmit}>
      <h2>{isArticle ? "Article" : "Petite annonce"}</h2>
      {isArticle ? (
        <>
          <label>Rubrique<select name="rubric" defaultValue={old?.rubric ?? 0}>{ARTICLE_RUBRICS.map((name, i) => <option key={name} value={i}>{name}</option>)}</select></label>
          <label>Titre<input name="title" required maxLength={MAX_ARTICLE_TITLE} defaultValue={old?.title} /></label>
        </>
      ) : (
        <label>Durée<select name="days" defaultValue={old?.days ?? 1}>{AD_PRICES.map((p) => <option key={p.days} value={p.days}>{plural(p.days, "jour")} : {formatNumber(p.gold)} kubors</option>)}</select></label>
      )}
      <label>Texte, {isArticle ? MAX_ARTICLE : MAX_AD} caractères au plus<textarea name="body" required rows={isArticle ? 12 : 3} maxLength={isArticle ? MAX_ARTICLE : MAX_AD} defaultValue={old?.body} /></label>
      <p><button className="primary" disabled={busy}>Enregistrer le brouillon</button> <button type="button" className="link" onClick={onCancel}>Annuler</button></p>
    </form>
  );
}

import { useRef, useState } from "react";
import { api, messageOf, useApi, type Grimoire, type Me } from "../api.ts";
import { formatNumber, ItemList, plural } from "../items.tsx";
import { Link } from "../router.tsx";

/** Chapitres du grimoire, dans l'ordre des images de titre, avec le nom de leur signet. */
const CHAPTERS: Record<string, string> = { elem: "elem", morph: "cos", stupid: "ip", cloth: "vet", object: "ca" };

export function GrimoirePage({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  const { data: grimoire, error, setError, reload } = useApi<Grimoire>("/api/grimoire");
  const [bought, setBought] = useState("");
  const [busy, setBusy] = useState(false);
  const [chapter, setChapter] = useState("");
  const [selected, setSelected] = useState("");
  const page = useRef<HTMLDivElement>(null);

  if (!grimoire) return <section className="page"><p role={error ? "alert" : undefined}>{error || "Chargement…"}</p></section>;

  const buy = async () => {
    setBusy(true);
    setError("");
    try {
      const { recipe } = await api<{ recipe: string }>("POST", "/api/recipes/random");
      setBought(recipe);
      await Promise.all([reload(), refresh()]);
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };

  // Le livre s'ouvre au premier chapitre qui contient une recette.
  const known = new Set(grimoire.recipes.map((r) => r.category));
  const rank = grimoire.ranks.find((r) => r.id === chapter) ?? grimoire.ranks.find((r) => known.has(r.category)) ?? grimoire.ranks[0];
  const recipes = grimoire.recipes.filter((r) => r.category === rank.category);
  const recipe = recipes.find((r) => r.id === selected) ?? recipes[0];
  return (
    <section className="page wide">
      <h1>Grimoire</h1>
      <p>{plural(grimoire.recipes.length, "recette")} sur {grimoire.total}. Une recette réussie peut faire monter votre rang dans sa catégorie.</p>
      <div className="buy">
        <button className="primary" disabled={busy || me.tokens < 1} onClick={buy}>Acheter une recette au hasard (1 pyram)</button>
        <p role="status">{bought && <>Vous apprenez la recette <strong>{bought}</strong>.</>}</p>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <p className="hint">
        {grimoire.keeperAwayUntil
          ? `Le gardien des chaudrons est absent jusqu'à ${new Date(grimoire.keeperAwayUntil).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}. Les recettes interdites passent inaperçues.`
          : "Le gardien des chaudrons confisque le résultat des recettes interdites."}
      </p>

      <div className="book">
        <div className="chapters" role="group" aria-label="Chapitres">
          {grimoire.ranks.map((r) => (
            <button key={r.id} aria-pressed={r === rank} onClick={() => { setChapter(r.id); setSelected(""); }}><img src={`/skin/grim_menu_${CHAPTERS[r.id]}.gif`} alt={r.category} /></button>
          ))}
        </div>
        <div className="leaf">
          <h2><img src={`/skin/grim_title_${Object.keys(CHAPTERS).indexOf(rank.id)}.jpg`} alt={rank.category} /></h2>
          <p>{rank.rank}<small>{plural(rank.points, "point")}{rank.next !== null && ` sur ${rank.next}`}</small></p>
          <ul>
            {recipes.map((r) => (
              <li key={r.id}><button className="link" aria-pressed={r === recipe} onClick={() => { setSelected(r.id); page.current?.scrollIntoView({ block: "nearest" }); /* sur téléphone, la recette est au-dessus de la liste */ }}>{r.name}</button>{r.forbidden && <small>interdite</small>}</li>
            ))}
          </ul>
          {recipes.length === 0 && <p>Aucune recette dans ce chapitre.</p>}
        </div>
        <div ref={page} className="leaf" aria-live="polite">
          {recipe && (
            <>
              <h2>{recipe.name}</h2>
              <div className="ingredients"><ItemList items={Object.fromEntries(recipe.needs.map((n) => [n.item, n.quantity]))} /></div>
              <p>{recipe.description}</p>
              {recipe.flavor && <p className="flavor">{recipe.flavor}</p>}
              <small>Réussie {formatNumber(recipe.uses)} fois.{recipe.forbidden && " Recette interdite."}</small>
            </>
          )}
        </div>
      </div>
      <p><Link href="/chaudron">Aller au chaudron</Link></p>

    </section>
  );
}

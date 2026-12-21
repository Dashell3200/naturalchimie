import { useState } from "react";
import { api, messageOf, useApi, type Grimoire, type Me } from "../api.ts";
import { formatNumber, ItemList, plural } from "../items.tsx";
import { Link } from "../router.tsx";

export function GrimoirePage({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  const { data: grimoire, error, setError, reload } = useApi<Grimoire>("/api/grimoire");
  const [bought, setBought] = useState("");
  const [busy, setBusy] = useState(false);

  if (!grimoire) return <section className="panel page"><p role={error ? "alert" : undefined}>{error || "Chargement…"}</p></section>;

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

  return (
    <section className="panel page wide">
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

      <ul className="recipes detailed">
        {grimoire.recipes.map((r) => (
          <li key={r.id}>
            <h2>{r.name}</h2>
            <small>{r.category}{r.forbidden && ", interdite"}. Réussie {formatNumber(r.uses)} fois.</small>
            <ItemList items={Object.fromEntries(r.needs.map((n) => [n.item, n.quantity]))} />
            <p>{r.description}</p>
            {r.flavor && <p className="hint">{r.flavor}</p>}
          </li>
        ))}
      </ul>
      <p><Link href="/chaudron">Aller au chaudron</Link></p>

      <h2>Vos rangs</h2>
      <dl className="ranks">
        {grimoire.ranks.map((r) => (
          <div key={r.id}><dt>{r.category}</dt><dd>{r.rank} <small>{r.points}{r.next !== null && ` / ${r.next}`}</small></dd></div>
        ))}
      </dl>
    </section>
  );
}

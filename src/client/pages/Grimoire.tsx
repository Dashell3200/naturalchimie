import { useState } from "react";
import { api, messageOf, useApi, type Bag, type Grimoire, type Me } from "../api.ts";
import { Book } from "../Book.tsx";
import { ownedIngredients, plural } from "../items.tsx";
import { BackToGame, Link } from "../router.tsx";

export function GrimoirePage({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  const { data: grimoire, error, setError, reload } = useApi<Grimoire>("/api/grimoire");
  const { data: bag } = useApi<Bag>("/api/inventory");
  const [bought, setBought] = useState("");
  const [busy, setBusy] = useState(false);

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

  return (
    <section className="page wide">
      <h1 className="sr-only">Grimoire</h1>
      {error && <p role="alert" className="error">{error}</p>}
      {bag && <Book grimoire={grimoire} owned={ownedIngredients(bag)} />}
      <BackToGame />
      <div className="book-notes">
        <p>{plural(grimoire.recipes.length, "recette")} sur {grimoire.total}. Une recette réussie peut faire monter votre rang dans sa catégorie. <Link href="/chaudron">Aller au chaudron</Link></p>
        <p>
          {grimoire.keeperAwayUntil
            ? `Le gardien des chaudrons est absent jusqu'à ${new Date(grimoire.keeperAwayUntil).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}. Les recettes interdites passent inaperçues.`
            : "Le gardien des chaudrons confisque le résultat des recettes interdites."}
        </p>
        <div className="buy">
          <button className="primary" disabled={busy || me.tokens < 1} onClick={buy}>Acheter une recette au hasard (1 pyram)</button>
          <p role="status">{bought && <>Vous apprenez la recette <strong>{bought}</strong>.</>}</p>
        </div>
      </div>
    </section>
  );
}

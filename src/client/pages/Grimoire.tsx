import { useApi } from "../api.ts";
import type { Bag, Grimoire } from "../../contract.ts";
import { Book } from "../Book.tsx";
import { ownedIngredients, plural } from "../items.tsx";
import { BackToGame } from "../router.tsx";

export function GrimoirePage() {
  const { data: grimoire, error } = useApi<Grimoire>("/api/grimoire");
  const { data: bag } = useApi<Bag>("/api/inventory");

  if (!grimoire) return <section className="page"><p role={error ? "alert" : undefined}>{error || "Chargement…"}</p></section>;

  return (
    <section className="page wide">
      <h1 className="sr-only">Grimoire</h1>
      {bag && <Book grimoire={grimoire} owned={ownedIngredients(bag)} />}
      <BackToGame />
      <p className="book-notes">{plural(grimoire.recipes.length, "recette")} sur {grimoire.total}. Une recette réussie peut faire monter votre rang dans sa catégorie.</p>
    </section>
  );
}

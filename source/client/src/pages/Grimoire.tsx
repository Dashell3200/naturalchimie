import { useApi } from "../core/api.ts";
import type { Bag, Grimoire } from "../core/answers.ts";
import { Book } from "../components/Book.tsx";
import { t } from "../core/i18n.tsx";
import { ownedIngredients } from "../components/items.tsx";
import { Loading, LoadingPage } from "../core/requests.tsx";
import { BackToGame } from "../core/router.tsx";

export function GrimoirePage() {
  const { data: grimoire, error } = useApi<Grimoire>("/api/grimoire");
  const { data: bag, error: bagError } = useApi<Bag>("/api/inventory");

  if (!grimoire) return <LoadingPage error={error} />;

  return (
    <section className="page wide">
      <h1 className="sr-only">{t("common.grimoire")}</h1>
      {bag ? <Book grimoire={grimoire} owned={ownedIngredients(bag)} /> : <Loading error={bagError} />}
      <BackToGame />
      <p className="book-notes">{t("world.recipeCount", { count: grimoire.recipes.length, total: grimoire.total })}</p>
    </section>
  );
}

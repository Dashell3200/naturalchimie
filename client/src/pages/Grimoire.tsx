import { useApi } from "../api.ts";
import type { Bag, Grimoire } from "@naturalchimie/common/contract.ts";
import { Book } from "../Book.tsx";
import { t } from "../i18n.tsx";
import { ownedIngredients } from "../items.tsx";
import { LoadingPage } from "../requests.tsx";
import { BackToGame } from "../router.tsx";

export function GrimoirePage() {
  const { data: grimoire, error } = useApi<Grimoire>("/api/grimoire");
  const { data: bag } = useApi<Bag>("/api/inventory");

  if (!grimoire) return <LoadingPage error={error} />;

  return (
    <section className="page wide">
      <h1 className="sr-only">{t("common.grimoire")}</h1>
      {bag && <Book grimoire={grimoire} owned={ownedIngredients(bag)} />}
      <BackToGame />
      <p className="book-notes">{t("world.recipeCount", { count: grimoire.recipes.length, total: grimoire.total })}</p>
    </section>
  );
}

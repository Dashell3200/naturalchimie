import { useRef, useState, type ReactNode } from "react";
import type { Grimoire, KnownRecipe } from "./answers.ts";
import { pageCount } from "@naturalchimie/common/paging.ts";
import type { Quantities } from "@naturalchimie/common/quantities.ts";
import { byName, t, type TextId } from "./i18n.tsx";
import { ItemIcon } from "./items.tsx";

/** Grimoire chapters, in the order of the title images, with their bookmark name and introduction text. */
const CHAPTERS: { id: string; tab: string; intro: TextId }[] = [
  { id: "elem", tab: "elem", intro: "world.chapterElements" },
  { id: "morph", tab: "cos", intro: "world.chapterBody" },
  { id: "stupid", tab: "ip", intro: "world.chapterSilly" },
  { id: "cloth", tab: "vet", intro: "world.chapterClothes" },
  { id: "object", tab: "ca", intro: "world.chapterObjects" },
];
const PER_PAGE = 6;
const LAST_RANK_IMAGE = 3;

export const hasAll = (owned: Quantities, needs: KnownRecipe["needs"]) => needs.every((n) => (owned[n.item] ?? 0) >= n.quantity);

/** Item with its quantity in the corner, as in the original book. */
const Counted = ({ id, quantity }: { id: string; quantity: number }) => <span className="counted"><ItemIcon id={id} /><b>{quantity}</b></span>;

/** The recipe book: a chapter's list on the left, the chosen recipe on the right. */
export function Book({ grimoire, owned, action }: { grimoire: Grimoire; owned: Quantities; action?: (recipe: KnownRecipe) => ReactNode }) {
  const [chapter, setChapter] = useState(() => Math.max(0, grimoire.ranks.findIndex((r) => grimoire.recipes.some((k) => k.category === r.category))));
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState("");
  const right = useRef<HTMLDivElement>(null);

  const rank = grimoire.ranks[chapter];
  const { intro } = CHAPTERS[chapter];
  const recipes = grimoire.recipes.filter((r) => r.category === rank.category).sort((a, b) => Number(b.lent) - Number(a.lent) || byName(a, b));
  const pages = pageCount(recipes.length, PER_PAGE);
  const shown = Math.min(page, pages - 1);
  const recipe = recipes.find((r) => r.id === selected);

  const open = (index: number) => {
    setChapter(index);
    setPage(0);
    setSelected("");
  };
  const heading = (r: KnownRecipe) => (
    <>
      <span className="recipe-marks">
        <img src={`/smileys/${r.school}.gif`} alt="" />
        <img src={`/skin/rank_${Math.min(rank.level, LAST_RANK_IMAGE)}.jpg`} alt="" />
      </span>
      <strong>{r.name}</strong>
      <small>
        <img src={`/skin/puce_${hasAll(owned, r.needs) ? "tick" : "fail"}small.gif`} alt={t(hasAll(owned, r.needs) ? "world.ingredientsReady" : "world.ingredientsMissingNote")} />{" "}
        {r.description}{r.forbidden && ` ${t("world.forbiddenRecipe")}`}{r.lent && ` ${t("world.lentRecipe")}`}
      </small>
    </>
  );
  const result = (r: KnownRecipe) => (r.result ? <Counted id={r.result.item} quantity={r.result.quantity} /> : <img src={`/skin/recipe_${chapter}.png`} alt="" />);

  return (
    <div className="book">
      <div className="chapters" role="group" aria-label={t("world.chapters")}>
        {grimoire.ranks.map((r, i) => (
          <button key={r.id} aria-pressed={i === chapter} onClick={() => open(i)}><img src={`/skin/grim_menu_${CHAPTERS[i].tab}.gif`} alt={r.category} /></button>
        ))}
      </div>
      <div className="leaf">
        <p className="leaf-pages">
          <button className="link" aria-label={t("common.previousPage")} disabled={shown === 0} onClick={() => setPage(shown - 1)}>&lt;</button>
          {" "}{shown + 1}/{pages}{" "}
          <button className="link" aria-label={t("common.nextPage")} disabled={shown === pages - 1} onClick={() => setPage(shown + 1)}>&gt;</button>
        </p>
        <ul>
          {recipes.slice(shown * PER_PAGE, (shown + 1) * PER_PAGE).map((r) => (
            <li key={r.id}>
              {/* On phones, the recipe is shown above the list. */}
              <button className="recipe" aria-pressed={r === recipe} onClick={() => { setSelected(r.id); right.current?.scrollIntoView({ block: "nearest" }); }}>
                {heading(r)}
                <span className="recipe-result">{result(r)}</span>
              </button>
            </li>
          ))}
        </ul>
        {recipes.length === 0 && <p>{t("world.emptyChapter")}</p>}
      </div>
      <div ref={right} className="leaf" aria-live="polite">
        <h2><img src={`/skin/grim_title_${chapter}.jpg`} alt={rank.category} /></h2>
        {recipe ? (
          <>
            <div className="recipe">{heading(recipe)}</div>
            <div className="formula">
              <h3>{t("world.ingredients")}</h3>
              <p className="formula-needs">{recipe.needs.map((n) => <Counted key={n.item} id={n.item} quantity={n.quantity} />)}</p>
              <h3>{t("world.result")}</h3>
              <p className="formula-result">{result(recipe)}</p>
            </div>
            <div className="leaf-foot">
              {action?.(recipe)}
              {recipe.flavor && <details><summary>{t("world.learnMore")}</summary><p>{recipe.flavor}</p></details>}
              <small>{recipe.uses === 0 ? t("world.neverMade") : t("world.timesMade", { count: recipe.uses })}</small>
            </div>
          </>
        ) : (
          <>
            <p className="illumination">{t(intro)}</p>
            <p>{rank.rank}<small>{t("world.rankPoints", { count: rank.points, capped: rank.next !== null ? "yes" : "no", next: rank.next ?? 0 })}</small></p>
          </>
        )}
      </div>
    </div>
  );
}

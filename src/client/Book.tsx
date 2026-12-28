import { useRef, useState, type ReactNode } from "react";
import type { Grimoire, KnownRecipe } from "../contract.ts";
import { pageCount } from "../paging.ts";
import type { Quantities } from "../quantities.ts";
import { formatNumber, ItemIcon, plural } from "./items.tsx";

/** Chapitres du grimoire, dans l'ordre des images de titre, avec le nom de leur signet et leur texte d'introduction. */
const CHAPTERS: { id: string; tab: string; intro: string }[] = [
  { id: "elem", tab: "elem", intro: "La flemme d'aller au bout du monde chercher l'élément qui vous manque ? Créez-le vous-même !" },
  { id: "morph", tab: "cos", intro: "Altération du corps et souvent un peu de l'esprit, mais sans faire exprès." },
  { id: "stupid", tab: "ip", intro: "Ça ne sert à rien mais qu'est-ce qu'on s'amuse !" },
  { id: "cloth", tab: "vet", intro: "Personne n'a jamais réussi à ne pas se piquer avec une aiguille, alors on met les mains dans le chaudron. C'est beaucoup moins dangereux." },
  { id: "object", tab: "ca", intro: "Créer des objets magiques utiles ou pas utiles, puissants ou pas puissants." },
];
const PER_PAGE = 6;
const LAST_RANK_IMAGE = 3;

export const hasAll = (owned: Quantities, needs: KnownRecipe["needs"]) => needs.every((n) => (owned[n.item] ?? 0) >= n.quantity);

/** Objet avec sa quantité dans le coin, comme dans le livre d'origine. */
const Counted = ({ id, quantity }: { id: string; quantity: number }) => <span className="counted"><ItemIcon id={id} /><b>{quantity}</b></span>;

/** Le livre de recettes : la liste d'un chapitre à gauche, la recette choisie à droite. */
export function Book({ grimoire, owned, action }: { grimoire: Grimoire; owned: Quantities; action?: (recipe: KnownRecipe) => ReactNode }) {
  const [chapter, setChapter] = useState(() => Math.max(0, grimoire.ranks.findIndex((r) => grimoire.recipes.some((k) => k.category === r.category))));
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState("");
  const right = useRef<HTMLDivElement>(null);

  const rank = grimoire.ranks[chapter];
  const { intro } = CHAPTERS[chapter];
  const recipes = grimoire.recipes.filter((r) => r.category === rank.category);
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
        <img src={`/skin/puce_${hasAll(owned, r.needs) ? "tick" : "fail"}small.gif`} alt={hasAll(owned, r.needs) ? "Ingrédients réunis." : "Il manque des ingrédients."} />{" "}
        {r.description}{r.forbidden && " Interdite."}{r.lent && " Prêtée pour votre quête."}
      </small>
    </>
  );
  const result = (r: KnownRecipe) => (r.result ? <Counted id={r.result.item} quantity={r.result.quantity} /> : <img src={`/skin/recipe_${chapter}.png`} alt="" />);

  return (
    <div className="book">
      <div className="chapters" role="group" aria-label="Chapitres">
        {grimoire.ranks.map((r, i) => (
          <button key={r.id} aria-pressed={i === chapter} onClick={() => open(i)}><img src={`/skin/grim_menu_${CHAPTERS[i].tab}.gif`} alt={r.category} /></button>
        ))}
      </div>
      <div className="leaf">
        <p className="leaf-pages">
          <button className="link" aria-label="Page précédente" disabled={shown === 0} onClick={() => setPage(shown - 1)}>&lt;</button>
          {" "}{shown + 1}/{pages}{" "}
          <button className="link" aria-label="Page suivante" disabled={shown === pages - 1} onClick={() => setPage(shown + 1)}>&gt;</button>
        </p>
        <ul>
          {recipes.slice(shown * PER_PAGE, (shown + 1) * PER_PAGE).map((r) => (
            <li key={r.id}>
              {/* Sur téléphone, la recette s'affiche au-dessus de la liste. */}
              <button className="recipe" aria-pressed={r === recipe} onClick={() => { setSelected(r.id); right.current?.scrollIntoView({ block: "nearest" }); }}>
                {heading(r)}
                <span className="recipe-result">{result(r)}</span>
              </button>
            </li>
          ))}
        </ul>
        {recipes.length === 0 && <p>Aucune recette dans ce chapitre.</p>}
      </div>
      <div ref={right} className="leaf" aria-live="polite">
        <h2><img src={`/skin/grim_title_${chapter}.jpg`} alt={rank.category} /></h2>
        {recipe ? (
          <>
            <div className="recipe">{heading(recipe)}</div>
            <div className="formula">
              <h3>Ingrédients</h3>
              <p className="formula-needs">{recipe.needs.map((n) => <Counted key={n.item} id={n.item} quantity={n.quantity} />)}</p>
              <h3>Résultat</h3>
              <p className="formula-result">{result(recipe)}</p>
            </div>
            <div className="leaf-foot">
              {action?.(recipe)}
              {recipe.flavor && <details><summary>En savoir plus</summary><p>{recipe.flavor}</p></details>}
              <small>{recipe.uses === 0 ? "Jamais réussie." : `Réussie ${formatNumber(recipe.uses)} fois.`}</small>
            </div>
          </>
        ) : (
          <>
            <p className="illumination">{intro}</p>
            <p>{rank.rank}<small>{plural(rank.points, "point")}{rank.next !== null && ` sur ${rank.next}`}</small></p>
          </>
        )}
      </div>
    </div>
  );
}

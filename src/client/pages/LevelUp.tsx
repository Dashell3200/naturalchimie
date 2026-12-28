import { useState } from "react";
import { api, messageOf } from "../api.ts";
import type { Me } from "../../contract.ts";

/** Page de passage de niveau, refaite d'après une image du jeu d'origine : une recette à choisir par catégorie. */
export function LevelUp({ grade, up, refresh }: { grade: number; up: NonNullable<Me["gradeUp"]>; refresh: () => Promise<void> }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const recipe = up.recipes.find((r) => r.id === chosen);

  const confirm = async () => {
    setBusy(true);
    try {
      await api("POST", "/api/grade", { recipe: chosen });
      setError("");
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };

  return (
    <section className="level-up">
      <div>
        <h1>Félicitations !</h1>
        <p>Vous passez <b>niveau {grade}</b>, vous voilà <b>{up.name}</b>.</p>
        <p>Vous gagnez maintenant <b>{up.elements} (+{up.more})</b> éléments à chaque partie.</p>
        <h1>Récompense</h1>
        <p>{up.recipes.length ? <>Choisissez <strong>une nouvelle recette</strong> dans la catégorie de votre choix, puis validez.</> : "Vous possédez déjà toutes les recettes de la Guilde."}</p>
        {up.schoolRecipe && <p>Votre école vous offre aussi une de ses recettes : <strong>{up.schoolRecipe}</strong>.</p>}
        <p aria-live="polite">{recipe && <><strong>{recipe.name}</strong><br />{recipe.description}</>}</p>
      </div>
      <div className="pentagram">
        <svg viewBox="0 0 540 515" aria-hidden="true">
          <path d="M270 0 535 200 437 510 107 503 2 187Z" fill="#3a3141" stroke="#5a4a66" strokeWidth="3" />
          <circle cx="272" cy="276" r="222" fill="#1d1922" stroke="#6d5b79" strokeWidth="18" />
          <path d="M145 110 465 348 75 341 392 113 272 485Z" fill="#4d4256" fillRule="evenodd" stroke="#17131b" strokeWidth="4" />
        </svg>
        {up.recipes.map((r) => (
          <button key={r.id} className={`link medallion ${r.category}`} aria-pressed={r.id === chosen} onClick={() => setChosen(r.id)}>
            <span>{r.categoryName}</span>
            <img src={`/skin/quills/${r.category}.webp`} alt="" />
          </button>
        ))}
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <button className="validate" disabled={busy || (up.recipes.length > 0 && !chosen)} onClick={confirm}>Valider</button>
    </section>
  );
}

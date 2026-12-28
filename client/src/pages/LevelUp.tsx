import { useState } from "react";
import { api } from "../api.ts";
import type { Me } from "@naturalchimie/common/contract.ts";
import { t, T } from "../i18n.tsx";
import { useAction, Failure } from "../requests.tsx";

/** Level-up page, rebuilt from an image of the original game: one recipe to choose per category. */
export function LevelUp({ grade, up, refresh }: { grade: number; up: NonNullable<Me["gradeUp"]>; refresh: () => Promise<void> }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  const recipe = up.recipes.find((r) => r.id === chosen);

  const confirm = () =>
    run(async () => {
      await api("POST", "/api/grade", { recipe: chosen });
      await refresh();
    });

  return (
    <section className="level-up">
      <div>
        <h1>{t("player.congratulations")}</h1>
        <p><T id="player.levelReached" values={{ level: grade, name: up.name, b: (inside) => <b>{inside}</b> }} /></p>
        <p><T id="player.moreElements" values={{ elements: up.elements, more: up.more, b: (inside) => <b>{inside}</b> }} /></p>
        <h1>{t("player.reward")}</h1>
        <p>{up.recipes.length ? <T id="player.chooseRecipe" /> : t("player.allRecipes")}</p>
        {up.schoolRecipe && <p><T id="player.schoolRecipe" values={{ recipe: up.schoolRecipe }} /></p>}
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
      <Failure text={error} />
      <button className="validate" disabled={busy || (up.recipes.length > 0 && !chosen)} onClick={confirm}>{t("common.validate")}</button>
    </section>
  );
}

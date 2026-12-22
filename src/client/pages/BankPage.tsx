import type { Me } from "../api.ts";
import { formatNumber, plural } from "../items.tsx";
import { Link } from "../router.tsx";

/** La banque d'origine vendait des parties. Ce remake est gratuit : elle dit seulement comment en obtenir. */
export function BankPage({ me }: { me: Me }) {
  return (
    <section className="bank">
      <div className="bank-top">
        <h1>Vos parties</h1>
        <p>
          Ici, rien ne se vend : ce remake est gratuit.<br /><br />
          Chaque partie coûte un <strong>pyram</strong>, et votre réserve est <strong>complétée chaque jour</strong>.
        </p>
      </div>
      <div className="bank-desk">
        <p className="bank-plate">{formatNumber(me.tokens)} <small>{me.tokens > 1 ? "pyrams" : "pyram"}</small></p>
        <div className="bank-bar" title={`${plural(me.tokens, "pyram")}, pour ${me.dailyTokens} offerts par jour`}><i style={{ width: `${Math.min(100, (100 * me.tokens) / me.dailyTokens)}%` }} /></div>
        <ul>
          <li><img src="/skin/pyram.gif" alt="" /><p><strong>{plural(me.dailyTokens, "pyram")}</strong> chaque jour, si vous en avez moins.</p></li>
          <li><img src="/objects/surprise0.png" alt="" /><p><strong>Un peu de chance</strong> en ouvrant une caisse surprise.</p></li>
          <li><img src="/shop/recipe_random.png" alt="" /><p><strong>Une recette rare</strong> qui crée des pyrams.</p></li>
        </ul>
      </div>
      <p>Besoin de plus d'infos ? Consultez <Link href="/aide">l'aide du jeu</Link>.</p>
    </section>
  );
}

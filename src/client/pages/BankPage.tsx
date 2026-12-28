import type { Me } from "../../contract.ts";
import { formatNumber, plural } from "../items.tsx";
import { Link } from "../router.tsx";

/** La banque d'origine vendait des parties. Ce remake est gratuit : elle dit seulement comment en obtenir. */
export function BankPage({ me }: { me: Me }) {
  const bonuses = [
    { image: "bank_ico1", text: <><strong>{plural(me.dailyTokens, "pyram")}</strong> chaque jour, si vous en avez moins.</> },
    { image: "bank_ico2", text: <><strong>Un peu de chance</strong> en ouvrant une caisse surprise.</> },
    { image: "bank_ico3", text: <><strong>Une recette rare</strong> qui crée des pyrams.</> },
  ];
  return (
    <section className="bank">
      <div className="bank-top">
        <h1>Vos parties</h1>
        <div>
          <p>Ici, rien ne se vend : ce remake est gratuit.</p>
          <p>Chaque partie coûte un <strong>pyram <img src="/skin/pyram.gif" alt="" /></strong> et votre réserve est <strong>complétée chaque jour.</strong></p>
        </div>
      </div>
      <div className="bank-desk">
        <p className="bank-plate">{formatNumber(me.tokens)} <small>{me.tokens > 1 ? "pyrams" : "pyram"}</small></p>
        <div className="bank-bar" title={`${plural(me.tokens, "pyram")}, pour ${me.dailyTokens} offerts par jour`}><i style={{ width: `${Math.min(100, (100 * me.tokens) / me.dailyTokens)}%` }} /></div>
        <ul>
          {bonuses.map(({ image, text }) => <li key={image}><img src={`/skin/${image}.png`} alt="" /><p>{text}</p></li>)}
        </ul>
      </div>
      <p>Besoin de plus d'infos ? Consultez <Link href="/aide/bank">l'aide du jeu</Link>.</p>
    </section>
  );
}

import type { Me } from "@naturalchimie/common/contract.ts";
import { t, T } from "../i18n.tsx";
import { Link } from "../router.tsx";

/** The original bank sold plays. This remake is free: it only says how to get them. */
export function BankPage({ me }: { me: Me }) {
  const bonuses = [
    { image: "bank_ico1", text: <T id="world.bankDailyPyrams" values={{ count: me.dailyTokens }} /> },
    { image: "bank_ico2", text: <T id="world.bankLuck" /> },
    { image: "bank_ico3", text: <T id="world.bankRecipe" /> },
  ];
  return (
    <section className="bank">
      <div className="bank-top">
        <h1>{t("world.yourPlays")}</h1>
        <div>
          <p>{t("world.nothingForSale")}</p>
          <p><T id="world.playCostsPyram" values={{ icon: <img src="/skin/pyram.gif" alt="" /> }} /></p>
        </div>
      </div>
      <div className="bank-desk">
        <p className="bank-plate"><T id="world.bankStock" values={{ count: me.tokens, small: (inside) => <small>{inside}</small> }} /></p>
        <div className="bank-bar" title={t("world.bankBar", { count: me.tokens, daily: me.dailyTokens })}><i style={{ width: `${Math.min(100, (100 * me.tokens) / me.dailyTokens)}%` }} /></div>
        <ul>
          {bonuses.map(({ image, text }) => <li key={image}><img src={`/skin/${image}.png`} alt="" /><p>{text}</p></li>)}
        </ul>
      </div>
      <p><T id="world.bankHelp" values={{ link: (inside) => <Link href="/aide/bank">{inside}</Link> }} /></p>
    </section>
  );
}

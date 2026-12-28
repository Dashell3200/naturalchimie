import { useRef, useState, type ReactNode } from "react";
import { MAX_LOTS } from "@naturalchimie/common/limits.ts";
import { api, useApi } from "../core/api.ts";
import type { Product, Purchase, Shop } from "../core/answers.ts";
import { Price } from "../components/Digits.tsx";
import { t, T } from "../core/i18n.tsx";
import { ItemIcon, itemInfo } from "../components/items.tsx";
import { useAction, Failure, LoadingPage } from "../core/requests.tsx";
import { BackToGame, Link } from "../core/router.tsx";

type Tab = "buy" | "sell";

/** What is for sale or bought back, presented the same way in both tabs. */
type Offer = {
  id: string;
  name: string;
  description: string;
  picture: ReactNode;
  /** Quantity handed over or given each time. */
  lot: number;
  tokens: number;
  gold: number;
  wants: Product["wants"];
  stock: string | null;
  /** Why the trade is impossible, or null. */
  blocked: string | null;
  soldOut: boolean;
  max: number;
};

function productOffer(p: Product, shop: Shop): Offer {
  const blocked = p.owned ? t("world.alreadyYours") : p.locked ?? (p.left === 0 ? t("world.soldOutToday") : null);
  const missing = p.wants ? p.wants.some((w) => w.quantity > w.stock) : p.tokens > shop.tokens || p.gold > shop.gold;
  return {
    id: p.id,
    name: p.name,
    description: p.item ? itemInfo(p.item).description : p.description ?? "",
    picture: p.item ? <ItemIcon id={p.item} label={false} /> : p.image && <img src={p.image} alt="" />,
    lot: p.quantity,
    tokens: p.tokens,
    gold: p.gold,
    wants: p.wants,
    stock: p.left ? t("world.inStock", { count: p.left }) : null,
    blocked: blocked ?? (missing ? t(p.wants ? "world.missingWanted" : "world.cannotPay") : null),
    soldOut: blocked !== null,
    max: Math.max(1, Math.min(p.max, p.left ?? p.max)),
  };
}

const buyOffer = (b: Shop["buys"][number]): Offer => ({
  id: b.item,
  name: itemInfo(b.item).name,
  description: itemInfo(b.item).description,
  picture: <ItemIcon id={b.item} label={false} />,
  lot: b.lot,
  tokens: 0,
  gold: b.gold,
  wants: null,
  stock: t("world.youHaveStock", { count: b.stock }),
  blocked: null,
  soldOut: false,
  max: Math.min(MAX_LOTS, Math.floor(b.stock / b.lot)),
});

export function ShopPage({ id, refresh }: { id: string; refresh: () => Promise<void> }) {
  const url = `/api/shops/${encodeURIComponent(id)}`;
  const { data: shop, setData: setShop, error: loadError, reload } = useApi<Shop>(url);
  const [tab, setTab] = useState<Tab>("buy");
  const [selected, setSelected] = useState<string | null>(null);
  const [wanted, setWanted] = useState("1");
  const [message, setMessage] = useState("");
  const { run, busy, error, setError } = useAction();

  if (!shop) return <LoadingPage error={loadError}><p><Link href="/">{t("common.backToGame")}</Link></p></LoadingPage>;

  const offers = tab === "buy" ? shop.products.map((p) => productOffer(p, shop)) : shop.buys.map(buyOffer);
  const offer = offers.find((o) => o.id === selected);
  const quantity = offer ? Math.min(offer.max, Math.max(1, Math.trunc(Number(wanted)) || 1)) : 1;
  const tooDear = offer !== undefined && tab === "buy" && (offer.tokens * quantity > shop.tokens || offer.gold * quantity > shop.gold);

  const show = (next: Tab, choice: string | null) => {
    setTab(next);
    setSelected(choice);
    setWanted("1");
    setMessage("");
    setError("");
  };
  const trade = async (chosen: Offer) => {
    setMessage("");
    const body = { [tab === "buy" ? "product" : "item"]: chosen.id, quantity };
    await run(async () => {
      const answer = await api<Purchase>("POST", `${url}/${tab}`, body).catch(async (e) => {
        await reload(); // the day's stock may have changed in another tab
        throw e;
      });
      setShop(answer.shop);
      setMessage(t("world.shopReceived", { items: answer.received }));
      await refresh();
    });
  };

  return (
    <section className={id === "chx" ? "shop owl-desk" : "shop"}>
      <h1 className="sr-only">{shop.name}</h1>
      <div className="shop-tabs">
        <button aria-pressed={tab === "buy"} onClick={() => show("buy", null)}>{t("world.buy")}</button>
        {shop.buys.length > 0 || tab === "sell" ? <button aria-pressed={tab === "sell"} onClick={() => show("sell", null)}>{t("world.sell")}</button> : null}
      </div>
      <Shelf key={tab} offers={offers} selected={selected} onSelect={(choice) => show(tab, choice)} />
      <div className="deal">
        <div className="blackboard">
          <h2>{offer?.name ?? shop.name}</h2>
          <div aria-live="polite">
            <p>{offer ? offer.description : shop.intro}</p>
            {offer?.blocked && <p><strong>{offer.blocked}</strong></p>}
            {message && <p><strong>{message}</strong></p>}
            <Failure text={error} />
          </div>
          {offer && (
            <div className="bill">
              {offer.max > 1 && <label>{t("world.quantity")} <input type="number" min={1} max={offer.max} value={wanted} onChange={(e) => setWanted(e.target.value)} /></label>}
              <span><T id="world.price" values={{ price: offer.wants
                ? offer.wants.map((w) => <span key={w.item} className="wanted"><T id="world.wantedItem" values={{ quantity: w.quantity, item: <ItemIcon id={w.item} />, stock: w.stock }} /> </span>)
                : <Price tokens={offer.tokens * quantity} gold={offer.gold * quantity} /> }} /></span>
              {offer.lot > 1 && <span>{t("world.forQuantity", { count: offer.lot * quantity })}</span>}
            </div>
          )}
        </div>
        <button className="deal-button" disabled={!offer || busy || offer.blocked !== null || tooDear} onClick={() => offer && trade(offer)}>
          {t(tab === "sell" ? "world.sell" : offer?.wants ? "world.exchange" : "world.buy")}
        </button>
        <div className="vendor">
          {shop.face && <img src={`/people/${shop.face}.webp`} alt="" />}
          {offer && <span>{offer.picture}</span>}
        </div>
      </div>
      <BackToGame />
    </section>
  );
}

/** Two-row shelf, scrolled with the arrows. */
function Shelf({ offers, selected, onSelect }: { offers: Offer[]; selected: string | null; onSelect: (id: string) => void }) {
  const list = useRef<HTMLUListElement>(null);
  const scroll = (direction: number) => list.current!.scrollBy({ left: direction * list.current!.clientWidth, behavior: "smooth" });
  return (
    <div className="shelf">
      <button className="shelf-move prev" aria-label={t("world.previousArticles")} onClick={() => scroll(-1)} />
      <ul ref={list}>
        {offers.map((o) => (
          <li key={o.id}>
            <button className={o.soldOut ? "product sold-out" : "product"} title={o.name} aria-label={o.name} aria-pressed={o.id === selected} onClick={() => onSelect(o.id)}>
              {o.picture}
              {o.lot > 1 && <b>{o.lot}</b>}
              {o.wants ? <span className="price">{o.wants.length > 1 ? t("world.severalPumpkins") : `${o.wants[0].quantity} × ${itemInfo(o.wants[0].item).name}`}</span> : <Price tokens={o.tokens} gold={o.gold} />}
              {o.stock && <small>{o.stock}</small>}
            </button>
          </li>
        ))}
      </ul>
      <button className="shelf-move next" aria-label={t("world.nextArticles")} onClick={() => scroll(1)} />
    </div>
  );
}

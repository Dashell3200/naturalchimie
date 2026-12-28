import { useRef, useState, type ReactNode } from "react";
import { api, messageOf, useApi } from "../api.ts";
import type { Product, Purchase, Shop } from "../../contract.ts";
import { Price } from "../Digits.tsx";
import { ItemIcon, itemInfo } from "../items.tsx";
import { BackToGame, Link } from "../router.tsx";

const MAX_LOTS = 1000;
type Tab = "buy" | "sell";

/** Ce qui est en vente ou repris, présenté de la même façon dans les deux onglets. */
type Offer = {
  id: string;
  name: string;
  description: string;
  picture: ReactNode;
  /** Quantité remise ou donnée à chaque fois. */
  lot: number;
  tokens: number;
  gold: number;
  wants: Product["wants"];
  stock: string | null;
  /** Pourquoi l'échange est impossible, ou null. */
  blocked: string | null;
  soldOut: boolean;
  max: number;
};

function productOffer(p: Product, shop: Shop): Offer {
  const blocked = p.owned ? "Déjà à vous." : p.locked ?? (p.left === 0 ? "Épuisé pour aujourd'hui." : null);
  const missing = p.wants ? p.wants.some((w) => w.quantity > w.stock) : p.tokens > shop.tokens || p.gold > shop.gold;
  return {
    id: p.id,
    name: p.name,
    description: p.item ? itemInfo(p.item).description : p.description,
    picture: p.item ? <ItemIcon id={p.item} label={false} /> : p.image && <img src={p.image} alt="" />,
    lot: p.quantity,
    tokens: p.tokens,
    gold: p.gold,
    wants: p.wants,
    stock: p.left ? `${p.left} en stock` : null,
    blocked: blocked ?? (missing ? (p.wants ? "Vous n'avez pas ce qu'il demande." : "Vous n'avez pas de quoi payer.") : null),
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
  stock: `Vous en avez ${b.stock}`,
  blocked: null,
  soldOut: false,
  max: Math.min(MAX_LOTS, Math.floor(b.stock / b.lot)),
});

export function ShopPage({ id, refresh }: { id: string; refresh: () => Promise<void> }) {
  const url = `/api/shops/${encodeURIComponent(id)}`;
  const { data: shop, setData: setShop, error, setError, reload } = useApi<Shop>(url);
  const [tab, setTab] = useState<Tab>("buy");
  const [selected, setSelected] = useState<string | null>(null);
  const [wanted, setWanted] = useState("1");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  if (!shop) return <section className="page"><p role={error ? "alert" : undefined}>{error || "Chargement…"}</p><p><Link href="/">Retour en jeu</Link></p></section>;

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
    setBusy(true);
    setMessage("");
    try {
      const body = { [tab === "buy" ? "product" : "item"]: chosen.id, quantity };
      const answer = await api<Purchase>("POST", `${url}/${tab}`, body);
      setShop(answer.shop);
      setMessage(`Vous recevez : ${answer.received}.`);
      setError("");
      await refresh();
    } catch (e) {
      await reload(); // le stock du jour a pu changer dans un autre onglet
      setError(messageOf(e));
    }
    setBusy(false);
  };

  return (
    <section className={id === "chx" ? "shop owl-desk" : "shop"}>
      <h1 className="sr-only">{shop.name}</h1>
      <div className="shop-tabs">
        <button aria-pressed={tab === "buy"} onClick={() => show("buy", null)}>Acheter</button>
        {shop.buys.length > 0 || tab === "sell" ? <button aria-pressed={tab === "sell"} onClick={() => show("sell", null)}>Vendre</button> : null}
      </div>
      <Shelf key={tab} offers={offers} selected={selected} onSelect={(choice) => show(tab, choice)} />
      <div className="deal">
        <div className="blackboard">
          <h2>{offer?.name ?? shop.name}</h2>
          <div aria-live="polite">
            <p>{offer ? offer.description : shop.intro}</p>
            {offer?.blocked && <p><strong>{offer.blocked}</strong></p>}
            {message && <p><strong>{message}</strong></p>}
            {error && <p role="alert" className="error">{error}</p>}
          </div>
          {offer && (
            <div className="bill">
              {offer.max > 1 && <label>Quantité : <input type="number" min={1} max={offer.max} value={wanted} onChange={(e) => setWanted(e.target.value)} /></label>}
              <span>Prix : {offer.wants
                ? offer.wants.map((w) => <span key={w.item} className="wanted">{w.quantity} × <ItemIcon id={w.item} /> (vous en avez {w.stock}) </span>)
                : <Price tokens={offer.tokens * quantity} gold={offer.gold * quantity} />}</span>
              {offer.lot > 1 && <span>pour {offer.lot * quantity}</span>}
            </div>
          )}
        </div>
        <button className="deal-button" disabled={!offer || busy || offer.blocked !== null || tooDear} onClick={() => offer && trade(offer)}>
          {tab === "sell" ? "Vendre" : offer?.wants ? "Échanger" : "Acheter"}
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

/** Étagère de deux rangées, qu'on fait défiler avec les flèches. */
function Shelf({ offers, selected, onSelect }: { offers: Offer[]; selected: string | null; onSelect: (id: string) => void }) {
  const list = useRef<HTMLUListElement>(null);
  const scroll = (direction: number) => list.current!.scrollBy({ left: direction * list.current!.clientWidth, behavior: "smooth" });
  return (
    <div className="shelf">
      <button className="shelf-move prev" aria-label="Articles précédents" onClick={() => scroll(-1)} />
      <ul ref={list}>
        {offers.map((o) => (
          <li key={o.id}>
            <button className={o.soldOut ? "product sold-out" : "product"} title={o.name} aria-label={o.name} aria-pressed={o.id === selected} onClick={() => onSelect(o.id)}>
              {o.picture}
              {o.lot > 1 && <b>{o.lot}</b>}
              {o.wants ? <span className="price">{o.wants.length > 1 ? "Des courges" : `${o.wants[0].quantity} × ${itemInfo(o.wants[0].item).name}`}</span> : <Price tokens={o.tokens} gold={o.gold} />}
              {o.stock && <small>{o.stock}</small>}
            </button>
          </li>
        ))}
      </ul>
      <button className="shelf-move next" aria-label="Articles suivants" onClick={() => scroll(1)} />
    </div>
  );
}

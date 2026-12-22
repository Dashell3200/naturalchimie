import { useState } from "react";
import { api, messageOf, useApi, type Product, type Shop } from "../api.ts";
import { formatNumber, ItemIcon, itemInfo, plural } from "../items.tsx";
import { Link } from "../router.tsx";
import { Stage } from "../Stage.tsx";

const priceOf = (tokens: number, gold: number) =>
  [tokens && plural(tokens, "pyram"), gold && plural(gold, "kubor")].filter(Boolean).join(" et ") || "Gratuit";

export function ShopPage({ id, refresh }: { id: string; refresh: () => Promise<void> }) {
  const url = `/api/shops/${encodeURIComponent(id)}`;
  const { data: shop, setData: setShop, error, setError, reload } = useApi<Shop>(url);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  if (!shop) return <section className="page"><p role={error ? "alert" : undefined}>{error || "Chargement…"}</p><p><Link href="/royaume">Retour au royaume</Link></p></section>;

  const trade = async (action: "buy" | "sell", body: object) => {
    setBusy(true);
    setMessage("");
    try {
      const answer = await api<{ received: string; shop: Shop }>("POST", `${url}/${action}`, body);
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
    <section className="page wide">
      <p><Link href="/royaume">Retour au royaume</Link></p>
      <h1>{shop.name}</h1>
      <Stage place={shop.place} face={shop.face}><p>{shop.intro}</p></Stage>
      <div className="receipt" role="status">
        <strong>{plural(shop.tokens, "pyram")}, {plural(shop.gold, "kubor")}</strong> {message}
      </div>
      {error && <p role="alert" className="error">{error}</p>}

      <h2>À vendre</h2>
      <ul className="products">
        {shop.products.map((p) => (
          <ProductRow key={p.id} product={p} shop={shop} busy={busy} onBuy={(quantity) => trade("buy", { product: p.id, quantity })} />
        ))}
      </ul>

      {shop.buys.length > 0 && (
        <>
          <h2>Ce que la boutique vous reprend</h2>
          <ul className="products">
            {shop.buys.map((b) => {
              const lots = Math.floor(b.stock / b.lot);
              return (
                <li key={b.item}>
                  <ItemIcon id={b.item} />
                  <div><strong>{b.lot > 1 && `${b.lot} × `}{itemInfo(b.item).name}</strong><small>Vous en avez {formatNumber(b.stock)}</small></div>
                  <div className="trade">
                    <button disabled={busy} onClick={() => trade("sell", { item: b.item, quantity: 1 })}>Vendre pour {plural(b.gold, "kubor")}</button>
                    {lots > 1 && <button className="link" disabled={busy} onClick={() => trade("sell", { item: b.item, quantity: Math.min(lots, 1000) })}>Tout vendre ({formatNumber(b.gold * Math.min(lots, 1000))})</button>}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

const Wanted = ({ item, quantity }: { item: string; quantity: number }) => <span className="wanted">contre {quantity} × <ItemIcon id={item} /> {itemInfo(item).name}</span>;

function ProductRow({ product: p, shop, busy, onBuy }: { product: Product; shop: Shop; busy: boolean; onBuy: (quantity: number) => void }) {
  const [wanted, setWanted] = useState(1);
  const max = Math.max(1, Math.min(p.max, p.left ?? p.max));
  const quantity = Math.min(wanted, max);
  const canPay = (!p.wants || p.wants.quantity <= p.wants.stock) && p.tokens * quantity <= shop.tokens && p.gold * quantity <= shop.gold;
  const status = p.owned ? "Déjà à vous" : p.locked ?? (p.left === 0 ? "Épuisé pour aujourd'hui" : null);
  return (
    <li>
      {p.item ? <ItemIcon id={p.item} /> : <span />}
      <div>
        <strong>{p.quantity > 1 && `${p.quantity} × `}{p.name}</strong>
        <small>{p.item ? itemInfo(p.item).description : p.description}</small>
        {p.left !== null && p.left > 0 && !status && <small>Encore {formatNumber(p.left)} aujourd'hui</small>}
      </div>
      <div className="trade">
        {status ? (
          <><span>{p.wants ? <Wanted {...p.wants} /> : priceOf(p.tokens, p.gold)}</span><small>{status}</small></>
        ) : p.wants ? (
          <>
            <span><Wanted {...p.wants} /></span>
            <small>Vous en avez {formatNumber(p.wants.stock)}</small>
            <button disabled={busy || !canPay} onClick={() => onBuy(1)}>Échanger</button>
          </>
        ) : (
          <>
            {max > 1 && (
              <select aria-label={`Quantité : ${p.name}`} value={quantity} onChange={(e) => setWanted(Number(e.target.value))}>
                {Array.from({ length: max }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
              </select>
            )}
            <button disabled={busy || !canPay} onClick={() => onBuy(quantity)}>Acheter pour {priceOf(p.tokens * quantity, p.gold * quantity)}</button>
          </>
        )}
      </div>
    </li>
  );
}

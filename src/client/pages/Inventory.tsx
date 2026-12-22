import { useState } from "react";
import { api, messageOf, useApi, type Bag, type Me, type Quantities } from "../api.ts";
import { byOrder, ItemIcon, itemInfo, ItemList } from "../items.tsx";
import { Link } from "../router.tsx";

/** Objets qui servent hors d'une partie, d'après leur action dans l'archive. */
const USES: Record<string, string> = { refill: "Boire", ceat: "Manger", open: "Ouvrir", sopen: "Ouvrir", bopen: "Ouvrir", gopen: "Ouvrir", throw: "Lancer" };

export function InventoryPage({ me }: { me: Me }) {
  const { data: bag, setData: setBag, error, setError, reload } = useApi<Bag>("/api/inventory");
  const [selected, setSelected] = useState<string | null>(null);
  const [used, setUsed] = useState<{ text: string; items: Quantities } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!bag) return <section className="page"><p role={error ? "alert" : undefined}>{error || "Chargement…"}</p></section>;

  const fill = async (position: number, item: string | null) => {
    try {
      setBag(await api<Bag>("POST", "/api/belt", { position, item }));
      setError("");
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const use = async (item: string, to?: string) => {
    setBusy(true);
    setUsed(null);
    try {
      setUsed(to === undefined ? await api("POST", "/api/items/use", { item }) : await api("POST", "/api/items/throw", { to }));
      setError("");
      await reload();
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };

  const ids = Object.keys(bag.items).sort(byOrder);
  const item = selected && bag.items[selected] ? itemInfo(selected) : null;
  return (
    <section className="page wide">
      <h1>Inventaire</h1>
      <h2>Ceinture</h2>
      <p>Un objet rangé ici part avec vous dans la prochaine partie. S'il n'a pas servi, il revient dans l'inventaire.</p>
      {!me.beltAllowed && <p className="notice">La ceinture est interdite ici ({me.place}). Vos objets y restent, mais ne partent pas en partie.</p>}
      <div className="slots">
        {bag.belt.map((id, i) => (
          <div key={i} className="slot">
            {id ? <ItemIcon id={id} /> : <span className="hint">Vide</span>}
            {id && <span>{itemInfo(id).name}{!bag.items[id] && <small> (épuisé)</small>}</span>}
            {id && <button className="link" onClick={() => fill(i, null)}>Retirer</button>}
          </div>
        ))}
      </div>
      {error && <p role="alert" className="error">{error}</p>}

      {ids.length === 0 && <p>Votre inventaire est vide. <Link href="/">Jouez une partie</Link> pour récolter des éléments.</p>}
      <div className="satchel">
        <div>
          {ids.map((id) => {
            const usable = USES[itemInfo(id).action ?? ""];
            return (
              <button key={id} aria-pressed={id === selected} onClick={() => setSelected(id === selected ? null : id)}>
                <ItemIcon id={id} /> <span className="quantity">{bag.items[id]}</span>
                {usable && <span className="usable" title={usable}>!</span>}
              </button>
            );
          })}
        </div>
      </div>
      {Object.keys(bag.quest).length > 0 && (
        <>
          <h2>Mis de côté pour votre quête</h2>
          <ItemList items={bag.quest} />
        </>
      )}
      <div className="item-details" aria-live="polite">
        {used && <div className="outcome gain">{Object.keys(used.items).filter((id) => id !== "tokens" && id !== "gold").map((id) => <ItemIcon key={id} id={id} label={false} />)} <p>{used.text}</p></div>}
        {item ? (
          <>
            <h2>{item.name}</h2>
            <p>{item.description}</p>
            {item.help && item.help !== item.description && <p className="hint">{item.help}</p>}
            {item.action === "throw" ? (
              <form className="inline" onSubmit={(event) => { event.preventDefault(); void use(item.id, String(new FormData(event.currentTarget).get("to")).trim()); }}>
                <label>Sur qui ? <input name="to" required maxLength={20} /></label> <button className="primary" disabled={busy}>Lancer</button>
              </form>
            ) : item.action && USES[item.action] && <button className="primary" disabled={busy} onClick={() => use(item.id)}>{USES[item.action]}</button>}
            {item.playable && bag.belt.map((worn, i) => (
              <button key={i} className="primary" disabled={worn === item.id} onClick={() => fill(i, item.id)}>
                {worn === item.id ? "Dans la ceinture" : bag.belt.length > 1 ? `Mettre dans la poche ${i + 1}` : "Mettre dans la ceinture"}
              </button>
            ))}
          </>
        ) : (
          ids.length > 0 && <p className="hint">Touchez un objet pour savoir à quoi il sert.</p>
        )}
      </div>
    </section>
  );
}

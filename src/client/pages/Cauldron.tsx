import { useState } from "react";
import { api, messageOf, useApi, type Bag, type CauldronOutcome, type Grimoire, type Me, type Quantities } from "../api.ts";
import { Avatar } from "../Avatar.tsx";
import { byOrder, ItemIcon, itemInfo, ItemList } from "../items.tsx";
import { Link } from "../router.tsx";
import { Conversation } from "../Talk.tsx";

export function CauldronPage({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  const { data: bag, error: loadError, reload } = useApi<Bag>("/api/inventory");
  const { data: grimoire, reload: reloadGrimoire } = useApi<Grimoire>("/api/grimoire");
  const [pot, setPot] = useState<Quantities>({});
  const [outcome, setOutcome] = useState<CauldronOutcome | null>(null);
  /** Vrai quand le joueur a fini d'écouter le gardien qui commente sa recette. */
  const [heard, setHeard] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!bag) return <section className="page"><p role={loadError ? "alert" : undefined}>{loadError || "Chargement…"}</p></section>;

  const add = (id: string, n: number) => {
    const { [id]: current = 0, ...others } = pot;
    setPot(current + n > 0 ? { ...others, [id]: current + n } : others);
  };
  // Les objets de la quête s'ajoutent à l'inventaire, pour la recette qu'elle demande.
  const owned: Quantities = { ...bag.items };
  for (const [id, n] of Object.entries(bag.questIngredients)) owned[id] = (owned[id] ?? 0) + n;
  const has = (needs: { item: string; quantity: number }[]) => needs.every((n) => (owned[n.item] ?? 0) >= n.quantity);

  const brew = async () => {
    setBusy(true);
    setError("");
    setOutcome(null);
    setHeard(false);
    try {
      setOutcome(await api<CauldronOutcome>("POST", "/api/cauldron", { ingredients: pot }));
      setPot({});
    } catch (e) {
      setError(messageOf(e));
    }
    await Promise.all([reload(), reloadGrimoire(), refresh()]);
    setBusy(false);
  };

  const ingredients = Object.keys(owned).filter((id) => itemInfo(id).cauldron).sort(byOrder);
  const empty = Object.keys(pot).length === 0;
  return (
    <section className="page wide">
      <h1>Chaudron</h1>
      {grimoire && !grimoire.cauldronHere && <p className="notice">Il n'y a pas de chaudron ici. Allez à la Salle des chaudrons, à côté du Donjon K, pour transmuter. <Link href="/royaume">Ouvrir la carte</Link></p>}
      <p>Jetez les ingrédients d'une recette, ou tentez un mélange au hasard. Les ingrédients sont perdus même si rien ne se passe.</p>

      <div className="cauldron">
        <div>
          <h2>Vos ingrédients</h2>
          {ingredients.length === 0 && <p>Vous n'avez aucun ingrédient. <Link href="/jouer">Jouez une partie</Link> pour en récolter.</p>}
          <div className="item-grid">
            {ingredients.map((id) => {
              const left = owned[id] - (pot[id] ?? 0);
              return (
                <button key={id} disabled={left < 1 || busy} onClick={() => add(id, 1)} title={`Ajouter : ${itemInfo(id).name}`}>
                  <ItemIcon id={id} /> <span className="quantity">{left}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="pot">
          <h2>Dans le chaudron</h2>
          <div className="item-grid">
            {empty && <p className="hint">Touchez un ingrédient pour l'ajouter.</p>}
            {Object.keys(pot).sort(byOrder).map((id) => (
              <button key={id} disabled={busy} onClick={() => add(id, -1)} title={`Retirer : ${itemInfo(id).name}`}>
                <ItemIcon id={id} /> <span className="quantity">{pot[id]}</span>
              </button>
            ))}
          </div>
          <button className="primary" disabled={empty || busy || !grimoire?.cauldronHere} onClick={brew}>Transmuter</button>
          {!empty && <button className="link" disabled={busy} onClick={() => setPot({})}>Vider</button>}
        </div>
      </div>

      <div role="status" className="outcome">{outcome && <Outcome outcome={outcome} avatar={me.avatar} />}</div>
      {outcome?.success && outcome.view && !heard && <Conversation place="gucaul" start={outcome.view} username={me.username} onChange={refresh} onClose={() => setHeard(true)} />}
      {error && <p role="alert" className="error">{error}</p>}

      <h2>Recettes connues</h2>
      {grimoire?.recipes.length === 0 && <p>Votre grimoire est vide pour l'instant.</p>}
      <ul className="recipes">
        {grimoire?.recipes.map((r) => (
          <li key={r.id}>
            <div><strong>{r.name}</strong><small> {r.category}{r.forbidden && ", interdite"}{r.lent && ", prêtée pour votre quête"}</small></div>
            <ItemList items={Object.fromEntries(r.needs.map((n) => [n.item, n.quantity]))} />
            <button disabled={!has(r.needs) || busy} onClick={() => { setPot(Object.fromEntries(r.needs.map((n) => [n.item, n.quantity]))); scrollTo(0, 0); }}>
              {has(r.needs) ? "Préparer" : "Il manque des ingrédients"}
            </button>
          </li>
        ))}
      </ul>
      <p><Link href="/grimoire">Ouvrir le grimoire</Link></p>
    </section>
  );
}

function Outcome({ outcome, avatar }: { outcome: CauldronOutcome; avatar: string }) {
  if (!outcome.success) return <p>Le mélange s'évapore. Ces ingrédients ne forment aucune recette.</p>;
  const { recipe, confiscated, result, rankUp, forQuest } = outcome;
  // Les pyrams et kubors gagnés sont déjà dits dans le texte.
  const items = Object.fromEntries(Object.entries(result.items).filter(([id]) => id !== "tokens" && id !== "gold"));
  return (
    <>
      <h2>{recipe}</h2>
      <div className="gain">{Object.keys(items).map((id) => <ItemIcon key={id} id={id} label={false} />)} <p>{result.text}</p></div>
      {(result.type === "face" || result.type === "spirit") && !confiscated && <Avatar face={avatar} frame="full" alt="Votre nouvelle apparence" />}
      {forQuest && <p><strong>Cette transmutation compte pour votre quête.</strong></p>}
      {confiscated && <p className="error">Recette interdite : le gardien des chaudrons a confisqué le résultat.</p>}
      {rankUp && <p><strong>Vous montez en rang : {rankUp.rank} ({rankUp.category})</strong></p>}
    </>
  );
}

import { useState } from "react";
import { ITEM_USES } from "@naturalchimie/common/itemUses.ts";
import { MAX_USERNAME } from "@naturalchimie/common/limits.ts";
import { api, useApi } from "../core/api.ts";
import type { Bag, ItemUse } from "../core/answers.ts";
import { t, T, type TextId } from "../core/i18n.tsx";
import { byOrder, ItemIcon, itemInfo, ItemList } from "../components/items.tsx";
import { useAction, Failure, LoadingPage } from "../core/requests.tsx";
import { BackToGame, Link } from "../core/router.tsx";

/** Items that are used outside a play, according to their action in the archive. */
const LABELS: Record<(typeof ITEM_USES)[number] | "throw", TextId> = {
  refill: "world.useDrink", ceat: "world.useEat", open: "world.useOpen", sopen: "world.useOpen", bopen: "world.useOpen", gopen: "world.useOpen",
  kexplode: "world.useBreakIntoRare", throw: "world.useThrow",
};
const USES: Partial<Record<string, TextId>> = LABELS;

export function InventoryPage() {
  const { data: bag, setData: setBag, error: loadError, reload } = useApi<Bag>("/api/inventory");
  const [selected, setSelected] = useState<string | null>(null);
  const [used, setUsed] = useState<ItemUse | null>(null);
  const { run, busy, error } = useAction();
  /** Belt pocket being filled. */
  const [pocket, setPocket] = useState<number | null>(null);

  if (!bag) return <LoadingPage error={loadError} />;

  const fill = async (position: number, item: string | null) => {
    await run(async () => setBag(await api<Bag>("POST", "/api/belt", { position, item })));
    setPocket(null);
  };

  const use = async (item: string, to?: string) => {
    setUsed(null);
    await run(async () => {
      setUsed(to === undefined ? await api<ItemUse>("POST", "/api/items/use", { item }) : await api<ItemUse>("POST", "/api/items/throw", { to }));
      await reload();
    });
  };

  const ids = Object.keys(bag.items).sort(byOrder);
  const item = selected && bag.items[selected] ? itemInfo(selected) : null;
  return (
    <section className="page wide">
      <h1>{t("world.backpack")}</h1>
      <Failure text={error || loadError} />

      {ids.length === 0 && <p><T id="world.emptyInventory" values={{ link: (inside) => <Link href="/jouer">{inside}</Link> }} /></p>}
      <div className="satchel">
        <div>
          {ids.map((id) => {
            const usable = USES[itemInfo(id).action ?? ""];
            return (
              <button key={id} aria-pressed={id === selected} onClick={() => setSelected(id === selected ? null : id)}>
                <ItemIcon id={id} /> <span className="quantity">{bag.items[id]}</span>
                {usable && <span className="usable" title={t(usable)}>!</span>}
              </button>
            );
          })}
        </div>
      </div>
      {Object.keys(bag.quest).length > 0 && (
        <>
          <h2>{t("world.setAsideForYourQuest")}</h2>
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
                <label>{t("world.throwAtWhom")} <input name="to" required maxLength={MAX_USERNAME} /></label> <button className="primary" disabled={busy}>{t("world.useThrow")}</button>
              </form>
            ) : item.action && USES[item.action] && <button className="primary" disabled={busy} onClick={() => use(item.id)}>{t(USES[item.action]!)}</button>}
            {item.playable && bag.belt.map((worn, i) => (
              <button key={i} className="primary" disabled={worn === item.id} onClick={() => fill(i, item.id)}>
                {worn === item.id ? t("world.inBelt") : bag.belt.length > 1 ? t("world.putInPocket", { pocket: i + 1 }) : t("world.putInBelt")}
              </button>
            ))}
          </>
        ) : (
          ids.length > 0 && <p className="hint">{t("world.touchItem")}</p>
        )}
      </div>

      <h1 className="belt-title">{t("world.alchemistBelt")}</h1>
      <div className="strap">
        {bag.belt.map((id, i) => (
          <button key={i} aria-expanded={pocket === i} onClick={() => setPocket(pocket === i ? null : i)} title={id ? itemInfo(id).name : t("common.emptyPocket")} aria-label={t("world.pocketLabel", { pocket: i + 1, filled: id ? "yes" : "no", item: id ? itemInfo(id).name : "" })}>
            {id && <ItemIcon id={id} label={false} />}
          </button>
        ))}
      </div>
      {pocket !== null && (
        <div className="pocket-choice">
          <h2>{t("world.fillPocket", { pocket: pocket + 1 })}</h2>
          <div>
            {ids.filter((id) => itemInfo(id).playable && id !== bag.belt[pocket]).map((id) => (
              <button key={id} onClick={() => fill(pocket, id)}><ItemIcon id={id} label={false} /> {itemInfo(id).name}</button>
            ))}
            {bag.belt[pocket] && <button onClick={() => fill(pocket, null)}>{t("world.emptyThePocket")}</button>}
          </div>
          {!ids.some((id) => itemInfo(id).playable) && <p>{t("world.nothingForBelt")}</p>}
        </div>
      )}
      <p className="panel small-print">{t("world.beltHint", { ranOut: bag.belt.some((id) => id && !bag.items[id]) ? "yes" : "no" })}</p>
      <BackToGame />
    </section>
  );
}

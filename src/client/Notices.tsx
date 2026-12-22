import { useEffect, useRef, useState, type ReactNode } from "react";
import { listenNotices, type Notice } from "./api.ts";
import { formatNumber, ItemList } from "./items.tsx";
import { Inline } from "./Markup.tsx";
import { navigate, usePath } from "./router.tsx";

const holds = new Set<(held: boolean) => void>();
/** Une partie retient les annonces jusqu'à la fin de sa dernière animation. */
export function useHeldNotices() {
  useEffect(() => {
    holds.forEach((set) => set(true));
    return () => holds.forEach((set) => set(false));
  }, []);
}

/** Montre la fin d'une quête à la place de la page, puis annonce le reste une chose à la fois. */
export function Notices({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<Notice[]>([]);
  const [held, setHeld] = useState(false);
  const path = usePath();
  const quest = held ? undefined : queue.find((n) => n.quest);
  const notice = held || quest ? undefined : queue.at(0);
  const drop = (done: Notice) => setQueue((current) => current.filter((n) => n !== done));

  useEffect(() => {
    const stop = listenNotices((more) => setQueue((current) => [...current, ...more]));
    holds.add(setHeld);
    return () => {
      stop();
      holds.delete(setHeld);
    };
  }, []);
  useEffect(() => {
    if (quest) scrollTo(0, 0);
  }, [quest]);
  // Suivre un lien du site quitte aussi la page de fin de quête.
  useEffect(() => {
    if (quest) drop(quest);
  }, [path]);

  return (
    <>
      {quest && <QuestDone notice={quest} quest={quest.quest!} close={() => drop(quest)} />}
      {/* La page reste en place derrière, pour la retrouver telle quelle au retour. */}
      <div className="kept" hidden={!!quest}>{children}</div>
      {notice && <Popup key={queue.length} notice={notice} close={() => drop(notice)} />}
    </>
  );
}

function Popup({ notice, close }: { notice: Notice; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current!.showModal(), []);
  return (
    <dialog ref={dialog} className="popup" aria-label={notice.title ?? "Annonce"} onCancel={(event) => { event.preventDefault(); close(); }}>
      {notice.title && <h2>{notice.title}</h2>}
      <p><Inline text={notice.text} /></p>
      {notice.rewards && notice.rewards.length > 0 && <ul>{notice.rewards.map((r) => <li key={r}>{r}</li>)}</ul>}
      {notice.items && Object.keys(notice.items).length > 0 && <ItemList items={notice.items} />}
      <button onClick={close} autoFocus>Continuer</button>
    </dialog>
  );
}

/** Fin d'une quête, avec ses récompenses, comme sur la page d'origine. */
function QuestDone({ notice, quest, close }: { notice: Notice; quest: NonNullable<Notice["quest"]>; close: () => void }) {
  const items = Object.keys(notice.items ?? {}).length > 0;
  return (
    <section className="quest-board quest-won" aria-label={notice.title}>
      <div className="quest-panel">
        <h2><img src="/skin/quest_won.webp" alt="Quête terminée :" /> {quest.name}</h2>
        <p className="about"><Inline text={notice.text} /></p>
        <h3><span>Récompenses</span></h3>
        <dl>
          {quest.xp > 0 && <><dt>Expérience :</dt><dd className="won-xp">{formatNumber(quest.xp)}</dd></>}
          {quest.gold > 0 && <><dt>Kubors :</dt><dd className="won-gold">{formatNumber(quest.gold)} <img src="/skin/kubor.gif" alt="" /></dd></>}
          {quest.reputations.map((r) => (
            <div key={r.school}>
              <dt>Réputation :</dt>
              <dd>
                <span className="reputation-bar" title={r.name}>
                  <img src={`/smileys/${r.school}.gif`} alt={r.name} />
                  <span>{r.rankName}<small>{r.percent} %</small></span>
                  <i style={{ width: `${r.percent}%` }} />
                </span>
                <b>{r.gained > 0 && "+"}{r.gained}</b>
              </dd>
            </div>
          ))}
          {items && <><dt>Objets :</dt><dd><ItemList items={notice.items!} /></dd></>}
          {notice.rewards?.map((r) => <div key={r}><dt>À vous :</dt><dd>{r}</dd></div>)}
        </dl>
        <p className="board-links">
          <button className="arrow-back" onClick={close}>Retour au jeu</button>
          <button className="arrow-next" onClick={() => { close(); navigate("/quete"); }}>Voir les quêtes disponibles</button>
        </p>
      </div>
    </section>
  );
}

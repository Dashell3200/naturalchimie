import { useEffect, useRef, useState, type Ref } from "react";
import { listenNotices, type Notice } from "./api.ts";
import { formatNumber, ItemList } from "./items.tsx";
import { Inline } from "./Markup.tsx";
import { navigate } from "./router.tsx";

/** Annonce une par une les étapes franchies et les récompenses. */
export function Notices() {
  const [queue, setQueue] = useState<Notice[]>([]);
  const dialog = useRef<HTMLDialogElement>(null);
  const notice = queue.at(0);
  useEffect(() => listenNotices((more) => setQueue((current) => [...current, ...more])), []);
  useEffect(() => {
    if (notice && !dialog.current!.open) dialog.current!.showModal();
  }, [notice]);
  if (!notice) return null;
  const next = () => {
    dialog.current!.close();
    setQueue(queue.slice(1));
  };
  if (notice.quest) return <QuestDone ref={dialog} notice={notice} quest={notice.quest} close={next} />;
  return (
    <dialog ref={dialog} className="popup" aria-label={notice.title ?? "Annonce"} onCancel={(event) => { event.preventDefault(); next(); }}>
      {notice.title && <h2>{notice.title}</h2>}
      <p><Inline text={notice.text} /></p>
      {notice.rewards && notice.rewards.length > 0 && <ul>{notice.rewards.map((r) => <li key={r}>{r}</li>)}</ul>}
      {notice.items && Object.keys(notice.items).length > 0 && <ItemList items={notice.items} />}
      <button onClick={next} autoFocus>Continuer</button>
    </dialog>
  );
}

/** Fin d'une quête, avec ses récompenses, comme sur la page d'origine. */
function QuestDone({ ref, notice, quest, close }: { ref: Ref<HTMLDialogElement>; notice: Notice; quest: NonNullable<Notice["quest"]>; close: () => void }) {
  const items = Object.keys(notice.items ?? {}).length > 0;
  return (
    <dialog ref={ref} className="quest-board quest-done" aria-label={notice.title} onCancel={(event) => { event.preventDefault(); close(); }}>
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
          <button className="arrow-back" onClick={close} autoFocus>Retour au jeu</button>
          <button className="arrow-next" onClick={() => { close(); navigate("/quete"); }}>Voir les quêtes</button>
        </p>
      </div>
    </dialog>
  );
}

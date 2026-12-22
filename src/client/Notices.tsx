import { useEffect, useRef, useState } from "react";
import { listenNotices, type Notice } from "./api.ts";
import { ItemList } from "./items.tsx";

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
  return (
    <dialog ref={dialog} className="popup" aria-label={notice.title ?? "Annonce"} onCancel={(event) => { event.preventDefault(); next(); }}>
      {notice.title && <h2>{notice.title}</h2>}
      <p>{notice.text.split("**").map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}</p>
      {notice.rewards && notice.rewards.length > 0 && <ul>{notice.rewards.map((r) => <li key={r}>{r}</li>)}</ul>}
      {notice.items && Object.keys(notice.items).length > 0 && <ItemList items={notice.items} />}
      <button onClick={next} autoFocus>Continuer</button>
    </dialog>
  );
}

import { useEffect, useRef, useState } from "react";
import { api, messageOf, type DialogView, type Kingdom, type Talk as Reply } from "./api.ts";
import { ItemList } from "./items.tsx";
import { navigate } from "./router.tsx";
import { Stage } from "./Stage.tsx";

const PAGES: Record<string, string> = { play: "/", quest: "/quete", album: "/photos" };
const PAGE_NAMES: Record<string, string> = { play: "Jouer", quest: "Voir la quête", profile: "Mon profil", album: "Voir l'album photo" };

/** Habitants du lieu, et conversation en cours. */
export function Talk({ kingdom, username, onChange }: { kingdom: Kingdom; username: string; onChange: () => Promise<void> }) {
  const [start, setStart] = useState<DialogView | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const opened = useRef({ place: "", dialogs: new Set<string>() });

  const open = async (dialog: string) => {
    setBusy(true);
    setError("");
    try {
      setStart((await api<Reply>("POST", "/api/talk", { dialog })).view);
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };

  // Certains personnages parlent dès qu'on arrive, une seule fois par visite.
  const { id: place } = kingdom.place;
  const waiting = kingdom.people.find((p) => p.auto && !(opened.current.place === place && opened.current.dialogs.has(p.id)));
  useEffect(() => {
    if (opened.current.place !== place) {
      opened.current = { place, dialogs: new Set() };
      if (start) return setStart(null); // la conversation s'arrête quand on s'en va
    }
    if (!waiting || start || busy) return;
    opened.current.dialogs.add(waiting.id);
    void open(waiting.id);
  }, [place, waiting?.id, start, busy]);

  if (start) return <Conversation start={start} place={kingdom.place.id} username={username} onChange={onChange} onClose={() => setStart(null)} />;
  // Ceux qui viennent d'eux-mêmes ne sont listés que s'ils font avancer la quête.
  const people = kingdom.people.filter((p) => p.forQuest || !p.auto);
  if (!people.length && !error) return null;
  return (
    <div>
      {error && <p role="alert" className="error">{error}</p>}
      <h2>À qui parler ?</h2>
      <ul className="choices people">
        {people.map((p) => (
          <li key={p.id}><button className={p.forQuest ? "for-quest" : undefined} disabled={busy} onClick={() => open(p.id)}>{p.name}{p.forQuest && <small> pour votre quête</small>}</button></li>
        ))}
      </ul>
    </div>
  );
}

type Props = { start: DialogView; place: string; username: string; onChange: () => Promise<void>; onClose: () => void };

/** Une conversation, de sa première réplique à la dernière. */
export function Conversation({ start, place, username, onChange, onClose }: Props) {
  const [view, setView] = useState(start);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => void box.current?.scrollIntoView({ block: "nearest" }), [view]);
  // Une réplique sans réponse possible termine la conversation : la suite a pu changer ailleurs.
  const ended = view.choices.length === 0;
  useEffect(() => {
    if (ended) void onChange();
  }, [ended]);

  const answer = async (choice: string) => {
    setBusy(true);
    try {
      const { view: next } = await api<Reply>("POST", "/api/talk/answer", { choice });
      setError("");
      if (next) setView(next);
      else {
        await onChange();
        return onClose();
      }
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };
  const accept = async (quest: string) => {
    setBusy(true);
    try {
      await api("POST", "/api/quests/accept", { quest });
      await onChange();
      return onClose();
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };
  const go = (page: string) => navigate(PAGES[page] ?? `/joueur/${encodeURIComponent(username)}`);

  return (
    <div ref={box} className="conversation" role="region" aria-label={`Conversation : ${view.person}`} aria-live="polite">
      <Stage place={place} face={view.face} narration={view.narration}>
        <h2>{view.person}</h2>
        {view.text && <p>{view.text}</p>}
      </Stage>
      <div className="talk">
      {Object.keys(view.items).length > 0 && <div className="received"><strong>Vous recevez :</strong> <ItemList items={view.items} /></div>}
      {view.offers && <Offers view={view} busy={busy} onAccept={accept} />}
      {error && <p role="alert" className="error">{error}</p>}
      <ul className="answers">
        {view.choices.map((c) => <li key={c.id}><button disabled={busy} onClick={() => answer(c.id)}>{c.text}</button></li>)}
        {ended && view.go && <li><button onClick={() => go(view.go!)}>{PAGE_NAMES[view.go]}</button></li>}
        {(ended || error) && <li><button disabled={busy} onClick={onClose}>Fermer</button></li>}
      </ul>
      </div>
    </div>
  );
}

function Offers({ view, busy, onAccept }: { view: DialogView; busy: boolean; onAccept: (quest: string) => void }) {
  return (
    <div className="offers">
      {view.offers!.length === 0 && <p>Aucune quête à vous confier pour le moment.</p>}
      {view.offers!.map((q) => (
        <article key={q.id}>
          <h3>{q.name}{q.daily && <small> quête du jour</small>}</h3>
          <p>{q.text}</p>
          <button disabled={busy} onClick={() => onAccept(q.id)}>Accepter la quête</button>
        </article>
      ))}
      {view.locked.map((q) => <p key={q.id} className="hint">{q.name} : {q.reason}</p>)}
    </div>
  );
}

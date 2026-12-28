import { useEffect, useRef, useState } from "react";
import { api } from "../core/api.ts";
import type { DialogView, Kingdom, Reply, DialogPage } from "../core/answers.ts";
import { profileOf } from "./community.tsx";
import { t, type TextId } from "../core/i18n.tsx";
import { ItemList } from "./items.tsx";
import { useAction, Failure } from "../core/requests.tsx";
import { navigate } from "../core/router.tsx";
import { Stage } from "./Stage.tsx";

const PAGES: Record<Exclude<DialogPage, "profile">, string> = { play: "/jouer", quest: "/quete", album: "/photos", wheel: "/roue", sponsored: "/filleuls", messages: "/messages" };
const PAGE_NAMES: Record<DialogPage, TextId> = { play: "common.play", quest: "world.seeQuest", profile: "world.myProfile", album: "world.seeAlbum", wheel: "world.seeWheel", sponsored: "world.seeSponsorship", messages: "world.readMessage" };

/** Inhabitants to talk to in the place, and the current conversation. */
export function useTalk(kingdom: Kingdom | null) {
  const [start, setStart] = useState<DialogView | null>(null);
  const { run, busy, error } = useAction();
  const opened = useRef({ place: "", dialogs: new Set<string>() });

  const open = async (dialog: string) => {
    await run(async () => {
      setStart((await api<Reply>("POST", "/api/talk", { dialog })).view);
    });
  };

  // Some characters speak as soon as you arrive, only once per visit.
  const place = kingdom?.place.id;
  const waiting = kingdom?.people.find((p) => p.auto && !(opened.current.place === place && opened.current.dialogs.has(p.id)));
  useEffect(() => {
    if (!place) return;
    if (opened.current.place !== place) {
      opened.current = { place, dialogs: new Set() };
      if (start) return setStart(null); // the conversation stops when you leave
    }
    if (!waiting || start || busy) return;
    opened.current.dialogs.add(waiting.id);
    void open(waiting.id);
  }, [place, waiting?.id, start, busy]);

  // Those who come on their own are only listed if they move the quest forward.
  const people = kingdom?.people.filter((p) => p.forQuest || !p.auto) ?? [];
  return { start, people, error, busy, open, close: () => setStart(null) };
}

type Props = { start: DialogView; place: string; username: string; onChange: () => Promise<void>; onClose: () => void };

/** A conversation, from its first line to its last. */
export function Conversation({ start, place, username, onChange, onClose }: Props) {
  const [view, setView] = useState(start);
  const { run, busy, error } = useAction();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => void box.current?.scrollIntoView({ block: "nearest" }), [view]);
  // A line with no possible answer ends the conversation: what comes next may have changed elsewhere.
  const ended = view.choices.length === 0;
  useEffect(() => {
    if (ended) void onChange();
  }, [ended]);

  const answer = (choice: string) =>
    run(async () => {
      const { view: next } = await api<Reply>("POST", "/api/talk/answer", { choice });
      if (next) return setView(next);
      await onChange();
      onClose();
    });
  const accept = (quest: string) =>
    run(async () => {
      await api("POST", "/api/quests/accept", { quest });
      await onChange();
      onClose();
    });
  const go = (page: DialogPage) => navigate(page === "profile" ? profileOf(username) : PAGES[page]);

  return (
    <div ref={box} className={view.haunted ? "conversation haunted" : "conversation"} role="region" aria-label={t("world.conversationWith", { person: view.person })} aria-live="polite">
      <Stage place={view.scene ?? place} face={view.face} narration={view.narration}>
        <h2>{view.person}</h2>
        {view.text && <p>{view.text}</p>}
      </Stage>
      <div className="talk">
      {Object.keys(view.items).length > 0 && <div className="received"><strong>{t("world.youReceive")}</strong> <ItemList items={view.items} /></div>}
      {view.offers && <Offers view={view} busy={busy} onAccept={accept} />}
      <Failure text={error} />
      <ul className="answers">
        {view.choices.map((c) => <li key={c.id}><button disabled={busy} onClick={() => answer(c.id)}>{c.text}</button></li>)}
        {ended && view.go && <li><button onClick={() => go(view.go!)}>{t(PAGE_NAMES[view.go])}</button></li>}
        {(ended || error) && <li><button disabled={busy} onClick={onClose}>{t("common.close")}</button></li>}
      </ul>
      </div>
    </div>
  );
}

function Offers({ view, busy, onAccept }: { view: DialogView; busy: boolean; onAccept: (quest: string) => void }) {
  return (
    <div className="offers">
      {view.offers!.length === 0 && <p>{t("world.noQuestForNow")}</p>}
      {view.offers!.map((q) => (
        <article key={q.id}>
          <h3>{q.name}{q.daily && <small> {t("world.dailyQuest")}</small>}</h3>
          <p>{q.text}</p>
          <button disabled={busy} onClick={() => onAccept(q.id)}>{t("world.acceptQuest")}</button>
        </article>
      ))}
      {view.locked.map((q) => <p key={q.id} className="hint">{t("world.lockedQuest", { quest: q.name, reason: q.reason })}</p>)}
    </div>
  );
}

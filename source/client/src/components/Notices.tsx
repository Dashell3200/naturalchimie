import { useEffect, useRef, useState, type ReactNode } from "react";
import { listenNotices } from "../core/api.ts";
import { t } from "../core/i18n.tsx";
import type { Notice } from "../core/answers.ts";
import { ItemList } from "./items.tsx";
import { Inline } from "./Markup.tsx";
import { navigate, usePath } from "../core/router.tsx";
import { Won, WonItems } from "./Digits.tsx";
import { ReputationGains } from "./schools.tsx";

const holds = new Set<(held: boolean) => void>();
/** A play holds back announcements until its last animation ends. */
export function useHeldNotices() {
  useEffect(() => {
    holds.forEach((set) => set(true));
    return () => holds.forEach((set) => set(false));
  }, []);
}

/** Shows the end of a quest in place of the page, then announces the rest one thing at a time. */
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
  // Following a site link also leaves the quest end page.
  useEffect(() => {
    if (quest) drop(quest);
  }, [path]);

  return (
    <>
      {quest && <QuestDone notice={quest} quest={quest.quest!} close={() => drop(quest)} />}
      {/* The page stays in place behind, so it is found just as it was on return. */}
      <div className="kept" hidden={!!quest}>{children}</div>
      {notice && <Popup key={queue.length} notice={notice} close={() => drop(notice)} />}
    </>
  );
}

function Popup({ notice, close }: { notice: Notice; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current!.showModal(), []);
  return (
    <dialog ref={dialog} className="popup" aria-label={notice.title ?? t("common.announcement")} onCancel={(event) => { event.preventDefault(); close(); }}>
      {notice.title && <h2>{notice.title}</h2>}
      <p><Inline text={notice.text} /></p>
      {notice.rewards && notice.rewards.length > 0 && <ul>{notice.rewards.map((r) => <li key={r}>{r}</li>)}</ul>}
      {notice.items && Object.keys(notice.items).length > 0 && <ItemList items={notice.items} />}
      <button onClick={close} autoFocus>{t("common.continue")}</button>
    </dialog>
  );
}

/** End of a quest, with its rewards, as on the original page. */
function QuestDone({ notice, quest, close }: { notice: Notice; quest: NonNullable<Notice["quest"]>; close: () => void }) {
  const items = Object.keys(notice.items ?? {}).length > 0;
  return (
    <section className="quest-board quest-won" aria-label={notice.title}>
      <div className="quest-panel">
        <h2><img src="/skin/quest_won.webp" alt={t("common.questDone")} /> {quest.name}</h2>
        <p className="about"><Inline text={notice.text} /></p>
        <h3><span>{t("common.rewards")}</span></h3>
        <dl>
          {quest.xp > 0 && <><dt>{t("common.experienceLabel")}</dt><dd><Won kind="xp" value={quest.xp} /></dd></>}
          {quest.gold > 0 && <><dt>{t("common.kuborsLabel")}</dt><dd><Won kind="kubor" value={quest.gold} /></dd></>}
          <ReputationGains gains={quest.reputations} />
          {items && <><dt>{t("common.itemsLabel")}</dt><dd><WonItems items={notice.items!} /></dd></>}
          {notice.rewards?.map((r) => <div key={r}><dt>{t("common.yoursLabel")}</dt><dd>{r}</dd></div>)}
        </dl>
        <p className="board-links">
          <button className="arrow-back" onClick={close}>{t("common.returnToGame")}</button>
          <button className="arrow-next" onClick={() => { close(); navigate("/quete"); }}>{t("common.seeQuests")}</button>
        </p>
      </div>
    </section>
  );
}

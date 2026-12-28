/** What Eternaltwin tells the player about. */
import { useState } from "react";
import { useApi } from "../core/api.ts";
import type { NotificationList } from "../core/answers.ts";
import { AllowAgain } from "../components/AllowAgain.tsx";
import { Pager } from "../components/community.tsx";
import { longTime } from "../core/dates.ts";
import { t } from "../core/i18n.tsx";
import { Failure, LoadingPage, useAct } from "../core/requests.tsx";
import { Link } from "../core/router.tsx";

export function NotificationsPage({ recount }: { recount: () => Promise<void> }) {
  const [page, setPage] = useState(1);
  const { data, error: loadError, reload } = useApi<NotificationList>(`/api/notifications?page=${page}`);
  const { act, busy, error } = useAct(() => Promise.all([reload(), recount()]));
  if (!data) return <LoadingPage error={loadError} />;
  const say = ({ kind, actor, title, count }: NotificationList["items"][number]) =>
    t(`community.notified.${kind}`, { actor: actor?.name ?? t("community.someone"), title: title ?? "…", count });
  return (
    <section className="page">
      <h1>{t("common.notifications")}</h1>
      {!data.allowed && <AllowAgain>{t("community.allowNotifications")}</AllowAgain>}
      {data.allowed && data.items.length === 0 && <p>{t("community.noNotification")}</p>}
      {data.items.some((item) => !item.read) && <p className="tools"><button className="link" disabled={busy} onClick={() => act("POST", "/api/notifications/read")}>{t("community.markAllAsRead")}</button></p>}
      <Failure text={error} />
      <ul className="topics">
        {data.items.map((item) => (
          <li key={item.id} className={item.read ? undefined : "unread"}>
            <div>
              {item.thread ? <Link href={`/messages/${item.thread}`}>{say(item)}</Link> : <a href={item.url} target="_blank" rel="noopener">{say(item)}</a>}
              {!item.read && <small> {t("community.newMark")}</small>}
            </div>
            <p className="hint">{longTime(item.at)}</p>
          </li>
        ))}
      </ul>
      <Pager page={data.page} pages={data.pages} onPage={setPage} />
    </section>
  );
}

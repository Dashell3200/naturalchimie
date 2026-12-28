import { rubricName } from "@naturalchimie/common/names.ts";
import { useState, type FormEvent } from "react";
import { AD_PRICES, adPrice, ARTICLE_RUBRICS, MAX_AD, MAX_ARTICLE, MAX_ARTICLE_TITLE, MAX_SUBMITTED } from "@naturalchimie/common/community.ts";
import { useApi } from "../core/api.ts";
import type { Me, PressItem } from "../core/answers.ts";
import { formatDate } from "../core/dates.ts";
import { t, type TextId, told } from "../core/i18n.tsx";
import { pressTitle } from "../components/community.tsx";
import { useAct, Failure, Loading } from "../core/requests.tsx";
import { Link } from "../core/router.tsx";

const STATUS: Record<PressItem["status"], TextId> = {
  draft: "community.statusDraft", submitted: "community.statusSubmitted", accepted: "community.statusAccepted", refused: "community.statusRefused", published: "community.statusPublished",
};
/** The status, with the day of publication or the reason for the refusal. */
function statusLine(item: PressItem) {
  let line = t(STATUS[item.status]);
  if (item.publishedOn) line = t("community.statusOn", { status: line, date: formatDate(item.publishedOn) });
  if (item.status === "refused" && item.refusal) line = t("community.statusReason", { status: line, reason: item.refusal });
  return line;
}

/** The player's texts for the newspaper, or their class's announcements. */
export function PressPage({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  return (
    <section className="page">
      <h1>{t("community.pressHeading")}</h1>
      <p>
        {t("community.pressIntro")}{" "}
        <Link href="/journal">{t("community.readJournal")}</Link>
      </p>
      <Press gold={me.gold} forClass={false} refresh={refresh} />
    </section>
  );
}

export function Press({ gold, forClass, refresh }: { gold: number; forClass: boolean; refresh: () => Promise<void> }) {
  const { data, error: loadError, reload } = useApi<PressItem[]>("/api/press");
  const { act, busy, error } = useAct(() => Promise.all([reload(), refresh()]));
  // Open text: an old one, or a new one.
  const [edited, setEdited] = useState<PressItem | PressItem["kind"] | null>(null);
  if (!data) return <Loading error={loadError} />;

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { rubric, days, title, body } = Object.fromEntries(new FormData(event.currentTarget));
    const isNew = typeof edited === "string";
    const kind = isNew ? edited : edited!.kind;
    const draft = kind === "article" ? { kind, rubric: Number(rubric), title, body } : { kind, days: Number(days), body, ...(forClass && { forClass }) };
    if (await act("POST", isNew ? "/api/press" : `/api/press/${edited!.id}`, draft)) setEdited(null);
  };
  const submit = (item: PressItem) => {
    const price = item.kind === "ad" ? adPrice(item.days!)! : 0;
    if (!price || confirm(t("community.adPriceConfirm", { price }))) void act("POST", `/api/press/${item.id}/submit`);
  };
  const items = data.filter((item) => item.forClass === forClass);
  return (
    <>
      {edited ? (
        <Editor key={typeof edited === "string" ? edited : edited.id} item={edited} busy={busy} onSubmit={save} onCancel={() => setEdited(null)} />
      ) : (
        <p className="actions">
          {!forClass && <button className="primary" onClick={() => setEdited("article")}>{t("community.writeArticle")}</button>}
          <button className="primary" onClick={() => setEdited("ad")}>{t("community.writeAd")}</button>
        </p>
      )}
      <Failure text={error} />
      <p className="hint">{t("community.pressLimits", { max: MAX_SUBMITTED, payer: forClass ? "class" : "player", gold })}</p>
      {items.length === 0 ? <p>{forClass ? t("community.noClassAd") : t("community.nothingWritten")}</p> : (
        <ul className="topics press">
          {items.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{pressTitle(item)}</strong>
                <p className="presentation">{item.kind === "ad" ? item.body : told(rubricName(item.rubric!))}</p>
                <p className="hint">{statusLine(item)}</p>
              </div>
              <p className="tools">
                {item.status === "draft" && <button disabled={busy} onClick={() => submit(item)}>{t("community.propose")}</button>}
                {(item.status === "draft" || item.status === "refused") && <button className="link" onClick={() => setEdited(item)}>{item.status === "refused" ? t("community.correct") : t("common.edit")}</button>}
                <button className="link" disabled={busy} onClick={() => confirm(t("community.deleteTextConfirm")) && act("DELETE", `/api/press/${item.id}`)}>{t("common.delete")}</button>
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Editor({ item, busy, onSubmit, onCancel }: { item: PressItem | PressItem["kind"]; busy: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onCancel: () => void }) {
  const old = typeof item === "string" ? null : item;
  const isArticle = (old?.kind ?? item) === "article";
  return (
    <form className="page writer" onSubmit={onSubmit}>
      <h2>{isArticle ? t("community.article") : t("community.ad")}</h2>
      {isArticle ? (
        <>
          <label>{t("community.rubric")}<select name="rubric" defaultValue={old?.rubric ?? 0}>{Array.from({ length: ARTICLE_RUBRICS }, (_, i) => <option key={i} value={i}>{told(rubricName(i))}</option>)}</select></label>
          <label>{t("community.topicTitle")}<input name="title" required maxLength={MAX_ARTICLE_TITLE} defaultValue={old?.title} /></label>
        </>
      ) : (
        <label>{t("community.duration")}<select name="days" defaultValue={old?.days ?? 1}>{AD_PRICES.map((p) => <option key={p.days} value={p.days}>{t("community.adOption", { days: p.days, price: p.gold })}</option>)}</select></label>
      )}
      <label>{t("community.textLimit", { max: isArticle ? MAX_ARTICLE : MAX_AD })}<textarea name="body" required rows={isArticle ? 12 : 3} maxLength={isArticle ? MAX_ARTICLE : MAX_AD} defaultValue={old?.body} /></label>
      <p><button className="primary" disabled={busy}>{t("community.saveDraft")}</button> <button type="button" className="link" onClick={onCancel}>{t("common.cancel")}</button></p>
    </form>
  );
}

import { useRef, useState, type ReactNode } from "react";
import { FREE_SMILEYS, INKS, MAX_REASON, PIN_SMILEYS, splitSmileys, STAMP, type SmileyId } from "@naturalchimie/common/community.ts";
import type { Perks, PressItem } from "@naturalchimie/common/contract.ts";
import { t } from "./i18n.tsx";
import { Link } from "./router.tsx";

/** Address of a player's profile. */
export const profileOf = (name: string) => `/joueur/${encodeURIComponent(name)}`;
export const PlayerLink = ({ name }: { name: string | null }) =>
  name === null ? <>{t("common.formerPlayer")}</> : <Link href={profileOf(name)}>{name}</Link>;

export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
  if (pages < 2) return null;
  return (
    <nav className="pager" aria-label={t("common.pages")}>
      <button disabled={page <= 1} onClick={() => onPage(page - 1)}>{t("common.previousPage")}</button>
      <span>{t("community.pageOf", { page, pages })}</span>
      <button disabled={page >= pages} onClick={() => onPage(page + 1)}>{t("common.nextPage")}</button>
    </nav>
  );
}

const smileyName = (id: string) => t(`community.smiley.${id as SmileyId}`);

const Smiley = ({ id }: { id: string }) => <img className="smiley" src={`/smileys/${id}.gif`} alt={smileyName(id)} title={smileyName(id)} />;

/** Text of a message, with its smileys. */
export const RichText = ({ text }: { text: string }) => <>{splitSmileys(text).map((part, i): ReactNode => (i % 2 ? <Smiley key={i} id={part} /> : part))}</>;
export const inkOf = (color: string | null) => (color === null ? undefined : INKS[Number(color)]?.color);

/** Text area for a forum message, with the colours and smileys the player owns. */
export function PostFields({ perks, maxLength }: { perks: Perks; maxLength: number }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [color, setColor] = useState("");
  const insert = (id: string) => {
    const field = area.current!;
    field.setRangeText(`:${id}:`, field.selectionStart, field.selectionEnd, "end");
    field.focus();
  };
  return (
    <>
      <textarea ref={area} name="body" aria-label={t("community.yourMessage")} rows={7} required maxLength={maxLength} style={{ color: inkOf(color || null) }} />
      {perks.colors.length > 0 && (
        <label className="ink">{t("community.inkColor")}{" "}
          <select name="color" value={color} onChange={(e) => setColor(e.target.value)}>
            <option value="">{t("community.inkNormal")}</option>
            {perks.colors.map((c) => <option key={c} value={c}>{t(`community.ink.${INKS[Number(c)].name}`)}</option>)}
          </select>
        </label>
      )}
      <div className="smileys">
        {[...FREE_SMILEYS, ...(perks.pin ? PIN_SMILEYS : [])].map((id) => <button key={id} type="button" onClick={() => insert(id)} title={smileyName(id)}><Smiley id={id} /></button>)}
        {perks.stamps > 0 && <button type="button" onClick={() => insert(STAMP)} title={t("community.smileyLeft", { name: smileyName(STAMP), count: perks.stamps })}><Smiley id={STAMP} /> ×{perks.stamps}</button>}
        {perks.smileys.map((s) => (
          <button key={s.name} type="button" onClick={() => insert(s.name)} title={t("community.smileyLeft", { name: smileyName(s.name), count: s.quantity })}><Smiley id={s.name} /> ×{s.quantity}</button>
        ))}
      </div>
    </>
  );
}

/** Asks for the reason for a report. Returns null if the player gives up. */
export function askReason(): string | null {
  const reason = prompt(t("community.reportPrompt"))?.trim();
  return reason ? reason.slice(0, MAX_REASON) : null;
}

/** An article has a title; an ad is known by how long it runs. */
export const pressTitle = (item: Pick<PressItem, "kind" | "title" | "days">) => (item.kind === "article" ? item.title : t("community.adTitle", { days: item.days! }));

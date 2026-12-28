import { useRef, useState, type ReactNode } from "react";
import { FREE_SMILEYS, INKS, MAX_REASON, PIN_SMILEYS, SMILEYS, splitSmileys, STAMP } from "../community.ts";
import { api, messageOf } from "./api.ts";
import type { Perks } from "../contract.ts";
import { Link } from "./router.tsx";

export const longTime = (at: string) => new Date(at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });

export const PlayerLink = ({ name }: { name: string | null }) =>
  name === null ? <>un ancien joueur</> : <Link href={`/joueur/${encodeURIComponent(name)}`}>{name}</Link>;

/** Lance une action, puis `after`. Rend vrai si elle a réussi. */
export function useAct(after: () => Promise<unknown>) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const act = async (method: "POST" | "DELETE", url: string, body?: object) => {
    setBusy(true);
    setError("");
    try {
      await api(method, url, body);
      await after();
      return true;
    } catch (e) {
      setError(messageOf(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { act, busy, error, setError };
}

export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
  if (pages < 2) return null;
  return (
    <nav className="pager" aria-label="Pages">
      <button disabled={page <= 1} onClick={() => onPage(page - 1)}>Page précédente</button>
      <span>Page {page} sur {pages}</span>
      <button disabled={page >= pages} onClick={() => onPage(page + 1)}>Page suivante</button>
    </nav>
  );
}

export const Smiley = ({ id }: { id: string }) => <img className="smiley" src={`/smileys/${id}.gif`} alt={SMILEYS[id]} title={SMILEYS[id]} />;

/** Texte d'un message, avec ses smileys. */
export const RichText = ({ text }: { text: string }) => <>{splitSmileys(text).map((part, i): ReactNode => (i % 2 ? <Smiley key={i} id={part} /> : part))}</>;
export const inkOf = (color: string | null) => (color === null ? undefined : INKS[Number(color)]?.color);

/** Zone de texte d'un message de forum, avec les couleurs et les smileys que le joueur possède. */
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
      <textarea ref={area} name="body" aria-label="Votre message" rows={7} required maxLength={maxLength} style={{ color: inkOf(color || null) }} />
      {perks.colors.length > 0 && (
        <label className="ink">Couleur{" "}
          <select name="color" value={color} onChange={(e) => setColor(e.target.value)}>
            <option value="">normale</option>
            {perks.colors.map((c) => <option key={c} value={c}>{INKS[Number(c)].name}</option>)}
          </select>
        </label>
      )}
      <div className="smileys">
        {Object.keys({ ...FREE_SMILEYS, ...(perks.pin && PIN_SMILEYS) }).map((id) => <button key={id} type="button" onClick={() => insert(id)} title={SMILEYS[id]}><Smiley id={id} /></button>)}
        {perks.stamps > 0 && <button type="button" onClick={() => insert(STAMP)} title={`${SMILEYS[STAMP]} : il vous en reste ${perks.stamps}`}><Smiley id={STAMP} /> ×{perks.stamps}</button>}
        {perks.smileys.map((s) => (
          <button key={s.name} type="button" onClick={() => insert(s.name)} title={`${SMILEYS[s.name]} : il vous en reste ${s.quantity}`}><Smiley id={s.name} /> ×{s.quantity}</button>
        ))}
      </div>
    </>
  );
}

/** Demande la raison d'un signalement. Rend null si le joueur renonce. */
export function askReason(): string | null {
  const reason = prompt("Que faut-il signaler aux modérateurs ?")?.trim();
  return reason ? reason.slice(0, MAX_REASON) : null;
}

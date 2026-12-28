import { reputationName } from "@naturalchimie/common/names.ts";
import { useState } from "react";
import { MAX_DEDICATION } from "@naturalchimie/common/community.ts";
import { useApi } from "../core/api.ts";
import type { Contact, Me, Profile, Rank, Reputation } from "../core/answers.ts";
import { RichText } from "../components/community.tsx";
import { t, T, told } from "../core/i18n.tsx";
import { useAct, Failure, LoadingPage } from "../core/requests.tsx";
import { Link } from "../core/router.tsx";
import { HIGHEST_RANK, LOWEST_RANK } from "@naturalchimie/common/schools.ts";
import { ReputationBar } from "../components/schools.tsx";

/** Test tubes of the original rack, from left to right: position and liquid of each category. */
const TUBES: Record<string, { left: number; liquid: number }> = {
  elem: { left: 72, liquid: 0 },
  morph: { left: 141, liquid: 1 },
  cloth: { left: 203, liquid: 2 },
  object: { left: 265, liquid: 3 },
  stupid: { left: 333, liquid: 4 },
};
const FULL_TUBE = 299;

function Tube({ rank }: { rank: Rank }) {
  const { left, liquid } = TUBES[rank.id];
  // As originally, a bottom of liquid stays visible even without any point.
  const height = 6 + Math.round((170 * Math.min(rank.points, FULL_TUBE)) / FULL_TUBE);
  const text = t("player.tube", { category: rank.category, rank: rank.rank, points: rank.points, more: rank.next === null ? "no" : "yes", next: String(rank.next) });
  return (
    <li style={{ left }} title={text}>
      <span className="sr-only">{text}</span>
      <i className="cork" style={{ backgroundImage: `url("/skin/cork_${rank.level}.gif")` }} />
      <i className="liquid" style={{ height, backgroundImage: `url("/skin/tube_${liquid}.jpg")` }} />
      <i className="surface" style={{ bottom: Math.max(6, height - 6), backgroundImage: `url("/skin/toptube_${liquid}.png")` }} />
    </li>
  );
}

const LevelTip = ({ profile }: { profile: Profile }) => (
  <div className="tip" role="tooltip"><div><p><T id="player.levelTip" values={{ level: profile.grade, count: profile.elementsWon }} /></p></div></div>
);
/** All reputation ranks, from best to worst, with the player's highlighted. */
const RankTip = ({ name: school, rank, points, next }: Reputation) => (
  <div className="tip" role="tooltip"><div>
    <p><T id="player.reputationPoints" values={{ school, points, more: next === null ? "no" : "yes", next: next ?? 0 }} /></p>
    <ul>
      {Array.from({ length: HIGHEST_RANK - LOWEST_RANK + 1 }, (_, i) => HIGHEST_RANK - i).map((value) => ({ value, name: told(reputationName(value)) })).map(({ value, name }) => (
        <li key={name} className={value > 2 ? "high" : value < 0 ? "low" : undefined}>{value} {value === rank ? <strong>{name}</strong> : name}</li>
      ))}
    </ul>
    <p><em>{t("player.reputationUse")}</em></p>
  </div></div>
);

function ContactButton({ username }: { username: string }) {
  const { data: contacts, reload } = useApi<Contact[]>("/api/contacts");
  const { act, busy, error } = useAct(reload);
  if (!contacts) return null;
  const isContact = contacts.some((c) => c.username === username);
  return <><button className="link" disabled={busy} onClick={() => act("POST", "/api/contacts", { username, contact: !isContact })}>{isContact ? t("player.removeContact") : t("player.addContact")}</button>{error && <span role="alert"> {error}</span>}</>;
}

export function ProfilePage({ username, me, refresh }: { username: string; me: Me | null; refresh: () => Promise<void> }) {
  const { data: profile, error, reload } = useApi<Profile>(`/api/players/${encodeURIComponent(username)}`);
  const [editing, setEditing] = useState(false);
  const { act, busy, error: actError } = useAct(async () => { await Promise.all([reload(), refresh()]); });

  if (error || !profile) return <LoadingPage error={error} />;
  const isMe = me?.username === profile.username;
  const titles = profile.goals.flatMap((g) => g.won);
  return (
    <section className="profile">
      <div className="user-plate">
        <div className="plate-level tipped" tabIndex={0}><T id="player.levelBadge" values={{ level: profile.grade, sr: (inside) => <span className="sr-only">{inside}</span> }} /><LevelTip profile={profile} /></div>
        <h1>{profile.username}</h1>
        {profile.schoolClass && <p className="plate-class"><T id="player.memberOf" values={{ name: profile.schoolClass.name, link: (inside) => <Link href={`/classes/${profile.schoolClass!.id}`}>{inside}</Link> }} /></p>}
        <div className="plate-rank tipped">{profile.gradeName}{profile.title && <small>{profile.title.name}</small>}<LevelTip profile={profile} /></div>
        {profile.school && <p className={`plate-school school-${profile.schoolId}`}><img src={`/smileys/${profile.schoolId}.gif`} alt={t("common.school")} /> {profile.school}</p>}
        <p className="plate-words">
          {profile.dedication ? <RichText text={profile.dedication} /> : isMe && t("player.noDedication")}{" "}
          {isMe && <button className="link" aria-expanded={editing} onClick={() => setEditing(!editing)}>{t("common.edit")}</button>}
        </p>
        {me && !isMe && <p className="plate-write"><Link href={`/messages/ecrire/${encodeURIComponent(profile.username)}`}>{t("player.writeTo", { name: profile.username })}</Link> <ContactButton username={profile.username} /></p>}
        <ul className="tubes" aria-label={t("player.ranks")}>{profile.ranks.map((r) => <Tube key={r.id} rank={r} />)}</ul>
        <div className="plate-reputations">{profile.reputations.map((r) => (
          <div key={r.id} className="tipped" tabIndex={0}>
            <ReputationBar school={r.id} hint={false} {...r} />
            <RankTip {...r} />
          </div>
        ))}</div>
      </div>

      {editing && (
        <form className="dedication" onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const title = String(form.get("title") ?? "") || null;
          if (title !== (profile.title?.id ?? null) && !(await act("POST", "/api/me/title", { title }))) return;
          if (await act("POST", "/api/me/dedication", { text: String(form.get("text")) })) setEditing(false);
        }}>
          <label>{t("player.yourDedication")} <input name="text" maxLength={MAX_DEDICATION} defaultValue={profile.dedication ?? ""} autoFocus /></label>
          {titles.length > 0 && (
            <label>{t("player.shownTitle")}{" "}
              <select name="title" defaultValue={profile.title?.id ?? ""}>
                <option value="">{t("player.noTitle")}</option>
                {titles.map((title) => <option key={title.id} value={title.id}>{title.name}</option>)}
              </select>
            </label>
          )}
          <button className="primary" disabled={busy}>{t("common.save")}</button>
        </form>
      )}
      <Failure text={actError} />

      <ul className="collection" aria-label={t("player.collection")}>
        {profile.collection.map((c) => <li key={c.id} title={`${c.name}. ${c.description}`}><img src={c.image} alt={c.name} /></li>)}
      </ul>
    </section>
  );
}

import { useState, type FormEvent, type ReactNode } from "react";
import { ALL_RIGHTS, hasRight, MAX_DELEGATES, MAX_PRESENTATION, MIN_MEMBERS, type Right, LEAVING_DELAY_DAYS, NEW_CLASS_HOURS } from "@naturalchimie/common/classRules.ts";
import raceData from "@naturalchimie/common/data/race.json" with { type: "json" };
import { SCHOOLS } from "@naturalchimie/common/schoolNames.ts";
import { api, useApi } from "../api.ts";
import type { ClassLogLine, Me, OwnClass } from "@naturalchimie/common/contract.ts";
import { Avatar } from "../Avatar.tsx";
import { RaceBanner } from "../classes.tsx";
import { PlayerLink } from "../community.tsx";
import { shortTime } from "../dates.ts";
import { formatNumber, t, T, type TextId } from "../i18n.tsx";
import { byOrder, itemInfo } from "../items.tsx";
import { useAction, Failure, LoadingPage, type Act } from "../requests.tsx";
import { Link } from "../router.tsx";
import { Press } from "./PressPage.tsx";
import { Knowledge, Objective, Ranking, ReputationGift, Wheels } from "./ClassRace.tsx";

const TABS: { id: string; name: TextId }[] = [
  { id: "", name: "classes.tabMine" },
  { id: "objectif", name: "classes.tabObjective" },
  { id: "savoirs", name: "classes.tabKnowledge" },
  { id: "rouages", name: "classes.tabWheels" },
  { id: "classement", name: "classes.tabRanking" },
  { id: "coffre", name: "classes.tabChest" },
  { id: "annonces", name: "common.classifieds" },
  { id: "recrutement", name: "classes.recruitment" },
  { id: "membres", name: "classes.tabMembers" },
];
const RIGHT_TEXTS: Record<Right, { name: TextId; description: TextId }> = {
  delegate: { name: "classes.rightDelegate", description: "classes.rightDelegateDescription" },
  scribe: { name: "classes.rightScribe", description: "classes.rightScribeDescription" },
  hunter: { name: "classes.rightHunter", description: "classes.rightHunterDescription" },
  tactician: { name: "classes.rightTactician", description: "classes.rightTacticianDescription" },
  researcher: { name: "classes.rightResearcher", description: "classes.rightResearcherDescription" },
  treasurer: { name: "classes.rightTreasurer", description: "classes.rightTreasurerDescription" },
};
/** `act` runs an action, then reloads the class. */
type TabProps = { data: OwnClass; me: Me; act: Act; busy: boolean; refresh: () => Promise<void> };

/** Pages reserved for members. */
export function ClassPage({ tab, me, refresh }: { tab: string; me: Me; refresh: () => Promise<void> }) {
  const { data, error: loadError, reload } = useApi<OwnClass>("/api/class");
  const { run, busy, error } = useAction();
  if (!data) return <LoadingPage error={loadError} />;

  const act: Act = (method, url, body) =>
    run(async () => {
      await api(method, url, body);
      // After a departure, `refresh` leads back to the class list.
      await refresh();
      if (url !== "/api/class/leave") await reload();
    });
  const Tab = { objectif: Objective, savoirs: Knowledge, rouages: Wheels, classement: Ranking, coffre: Chest, annonces: Ads, recrutement: Recruiting, membres: Members }[tab] ?? Home;
  return (
    <section className="page">
      <h1>{data.name}</h1>
      <nav className="tabs" aria-label={t("classes.classPages")}>
        {TABS.map(({ id, name }) => <Link key={id} href={id ? `/classe/${id}` : "/classe"} aria-current={tab === id ? "page" : undefined}>{t(name)}</Link>)}
        <Link href="/classes">{t("classes.classList")}</Link>
      </nav>
      <Failure text={error} />
      <Tab data={data} me={me} act={act} busy={busy} refresh={async () => { await reload(); }} />
    </section>
  );
}

function Home({ data, act, busy }: TabProps) {
  const [editing, setEditing] = useState(false);
  const missing = MIN_MEMBERS - data.members.length;
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await act("POST", "/api/class/presentation", { text: String(new FormData(event.currentTarget).get("text")) });
    setEditing(false);
  };
  return (
    <>
      <RaceBanner race={data.race} />
      <p>{missing > 0 ? t("classes.missingMembers", { missing }) : t("classes.enoughMembers", { members: data.members.length })}</p>
      <h2>{t("classes.presentation")}</h2>
      {editing ? (
        <form className="page" onSubmit={save}>
          <textarea name="text" aria-label={t("classes.presentationLabel")} defaultValue={data.presentation} maxLength={MAX_PRESENTATION} autoFocus />
          <p><button className="primary" disabled={busy}>{t("common.save")}</button> <button type="button" className="link" onClick={() => setEditing(false)}>{t("common.cancel")}</button></p>
        </form>
      ) : (
        <>
          <p className="presentation">{data.presentation || t("classes.noPresentation")}</p>
          <p>{hasRight(data.rights, "scribe") && <button onClick={() => setEditing(true)}>{t("common.edit")}</button>} <Link href={`/classes/${data.id}`}>{t("classes.publicPage")}</Link></p>
        </>
      )}
      <h2>{t("classes.history")}</h2>
      <Log lines={data.log} />
    </>
  );
}

function Chest({ data, me, act, busy }: TabProps) {
  const give = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    await act("POST", "/api/class/chest", { gold: Number(new FormData(form).get("gold")) });
    form.reset();
  };
  const gifts = data.log.filter((l) => l.kind === "gold" || l.kind === "reputation");
  return (
    <>
      <div className="chest">
        <h2>{t("classes.commonChest")}</h2>
        <p>{t("classes.chestRule")}</p>
        <dl className="stats"><div><dt>{t("classes.classKubors")}</dt><dd>{formatNumber(data.gold)}</dd></div></dl>
        {me.gold > 0 ? (
          <form className="form" onSubmit={give}>
            <label>{t("classes.yourGift", { gold: me.gold })}<input name="gold" type="number" required min={1} max={me.gold} /></label>
            <button className="primary" disabled={busy}>{t("classes.give")}</button>
          </form>
        ) : <p className="hint">{t("classes.noKubors")}</p>}
        <ReputationGift data={data} act={act} busy={busy} />
      </div>
      <h2>{t("classes.lastGifts")}</h2>
      {gifts.length === 0 ? <p>{t("classes.noGift")}</p> : <Log lines={gifts} />}
    </>
  );
}

function Ads({ data, refresh }: TabProps) {
  if (!hasRight(data.rights, "scribe")) return <p>{t("classes.adsRule")}</p>;
  return <Press gold={data.gold} forClass refresh={refresh} />;
}

function Recruiting({ data, act, busy }: TabProps) {
  const { applicants } = data;
  if (!applicants) return <p>{t("classes.recruitersRule")}</p>;
  return (
    <>
      <p>{t("classes.recruitingRule", { members: MIN_MEMBERS, hours: NEW_CLASS_HOURS })}</p>
      <p><T id="classes.recruitingState" values={{ open: data.recruiting ? "yes" : "no" }} /> <button disabled={busy} onClick={() => act("POST", "/api/class/recruiting", { open: !data.recruiting })}>{t(data.recruiting ? "classes.closeRecruiting" : "classes.openRecruiting")}</button></p>
      {data.recruitingBlocked && <p className="notice">{data.recruitingBlocked}</p>}
      <h2>{t("classes.pendingApplications")}</h2>
      {applicants.length === 0 && <p>{t("classes.noApplication")}</p>}
      <ul className="applicants">
        {applicants.map((a) => {
          const answer = (accept: boolean) => act("POST", `/api/class/applicants/${encodeURIComponent(a.username)}`, { accept });
          return (
            <li key={a.username}>
              <Avatar face={a.avatar} frame="portrait" alt="" />
              <span><T id="classes.applicant" values={{ name: <PlayerLink name={a.username} />, level: a.grade }} /></span>
              <button disabled={busy || data.recruitingBlocked !== null} onClick={() => answer(true)}>{t("common.accept")}</button>
              <button disabled={busy} onClick={() => answer(false)}>{t("classes.refuse")}</button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Members({ data, me, act, busy }: TabProps) {
  const isDelegate = data.rights.includes("delegate");
  const url = (username: string) => `/api/class/members/${encodeURIComponent(username)}`;
  const toggle = (member: OwnClass["members"][number], right: Right) => {
    const rights = member.rights.includes(right) ? member.rights.filter((r) => r !== right) : [...member.rights, right];
    if (member.username === me.username && right === "delegate" && !confirm(t("classes.dropDelegateConfirm"))) return;
    void act("POST", `${url(member.username)}/rights`, { rights });
  };
  return (
    <>
      <p>{isDelegate ? t("classes.rightsForDelegate", { max: MAX_DELEGATES }) : t("classes.rightsForOthers")}</p>
      <div className="scroll-x">
        <table className="rights">
          <thead>
            <tr><th>{t("classes.alchemist")}</th>{ALL_RIGHTS.map((r) => <th key={r}><img src={`/skin/class_${r}.gif`} alt={t(RIGHT_TEXTS[r].name)} title={t("classes.labelled", { name: t(RIGHT_TEXTS[r].name), value: t(RIGHT_TEXTS[r].description) })} /></th>)}{isDelegate && <th />}</tr>
          </thead>
          <tbody>
            {data.members.map((m) => (
              <tr key={m.username}>
                <td><PlayerLink name={m.username} /></td>
                {ALL_RIGHTS.map((r) => (
                  <td key={r}>
                    <input
                      type="checkbox" aria-label={t("classes.labelled", { name: m.username, value: t(RIGHT_TEXTS[r].name) })} checked={hasRight(m.rights, r)}
                      disabled={busy || !isDelegate || (r !== "delegate" && m.rights.includes("delegate"))} onChange={() => toggle(m, r)}
                    />
                  </td>
                ))}
                {isDelegate && (
                  <td>{!m.rights.includes("delegate") && <button className="link" disabled={busy} onClick={() => confirm(t("classes.fireConfirm", { name: m.username })) && act("DELETE", url(m.username))}>{t("classes.fire")}</button>}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="rights-legend">
        {ALL_RIGHTS.map((r) => <div key={r}><dt><img src={`/skin/class_${r}.gif`} alt="" /> {t(RIGHT_TEXTS[r].name)}</dt><dd>{t(RIGHT_TEXTS[r].description)}</dd></div>)}
      </dl>
      <h2>{t("classes.leaveClass")}</h2>
      <p>{data.members.length === 1 ? t("classes.lastMember") : t("classes.leaveRule", { days: LEAVING_DELAY_DAYS })}</p>
      <p><button className="danger" disabled={busy} onClick={() => confirm(t("classes.leaveConfirm")) && act("POST", "/api/class/leave")}>{t("classes.leaveClass")}</button></p>
    </>
  );
}

const LINES: Record<ClassLogLine["kind"], (l: ClassLogLine, author: ReactNode, target: ReactNode) => ReactNode> = {
  created: (_, author) => <T id="classes.logCreated" values={{ author }} />,
  joined: (_, author, target) => <T id="classes.logJoined" values={{ author, target }} />,
  left: (_, author) => <T id="classes.logLeft" values={{ author }} />,
  fired: (_, author, target) => <T id="classes.logFired" values={{ author, target }} />,
  rights: (_, author, target) => <T id="classes.logRights" values={{ author, target }} />,
  gold: (l, author) => <T id="classes.logGold" values={{ author, gold: l.gold! }} />,
  reputation: (l, author) => l.details!.school === "gu"
    ? <T id="classes.logGuildReputation" values={{ author, points: l.details!.points! }} />
    : <T id="classes.logSchoolReputation" values={{ author, points: l.details!.points!, school: SCHOOLS[l.details!.school!] }} />,
  given: (l, author) => (
    <><T id="classes.logGiven" values={{ author, items: listItems(l.details!.given!), bribed: l.gold ? "yes" : "no", gold: l.gold ?? 0 }} /><Powers ids={l.details!.powers} /></>
  ),
  completed: (l, author) => <><T id="classes.logCompleted" values={{ author, level: l.details!.level, prize: l.details!.prize === "wheel" ? "wheel" : "point" }} /><Powers ids={l.details!.powers} /></>,
  learned: (l, author) => <T id="classes.logLearned" values={{ author, knowledge: knowledgeName(l.details!.knowledge!), level: l.details!.points }} />,
  joker: (l, author) => <T id="classes.logJoker" values={{ author, gold: l.gold! }} />,
  jokerUsed: (_, author) => <T id="classes.logJokerUsed" values={{ author }} />,
  action: (l, author) => <T id="classes.logAction" values={{ author, knowledge: knowledgeName(l.details!.knowledge!), targeted: l.details!.item ? "yes" : "no", item: l.details!.item ? itemInfo(l.details!.item).name : "" }} />,
  ranked: (l) => <T id="classes.logRanked" values={{ rank: l.details!.rank, wheels: l.details!.wheels ?? 0 }} />,
  rewards: (l, author) => <T id="classes.logRewards" values={{ author, rewards: l.details!.rewards!.join(t("classes.listSeparator")) }} />,
  ad: (l, author) => <T id="classes.logAd" values={{ author, gold: l.gold! }} />,
  awarded: (l, author, target) => <T id="classes.logAwarded" values={{ author, target, item: l.details!.item }} />,
};
const knowledgeName = (id: string) => raceData.knowledges.find((k) => k.id === id)!.name;
const listItems = (items: Record<string, number>) => Object.keys(items).sort(byOrder).map((id) => `${items[id]} ${itemInfo(id).name}`).join(", ");
const Powers = ({ ids = [] }: { ids?: string[] }) => ids.length > 0 && <small> {t("classes.powersUsed", { names: ids.map(knowledgeName).join(", ") })}</small>;
const Name = ({ name }: { name: string | null }) => (name ? <strong>{name}</strong> : <>{t("common.formerPlayer")}</>);

const Log = ({ lines }: { lines: ClassLogLine[] }) => (
  <ul className="class-log">
    {lines.map((l) => (
      <li key={l.id}>
        <span>{LINES[l.kind](l, <Name name={l.author} />, <Name name={l.target} />)}</span>
        <time dateTime={l.at}>{shortTime(l.at)}</time>
      </li>
    ))}
  </ul>
);

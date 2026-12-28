import { useState, type ReactNode } from "react";
import { LEAVING_LOSS } from "@naturalchimie/common/schools.ts";
import { WELL_PLACE } from "@naturalchimie/common/landmarks.ts";
import { api, useApi } from "../core/api.ts";
import type { Kingdom, Me } from "../core/answers.ts";
import { t, T } from "../core/i18n.tsx";
import { RareElements } from "../components/items.tsx";
import { useAction, Failure, LoadingPage } from "../core/requests.tsx";
import { Link } from "../core/router.tsx";
import { Scene } from "../components/Stage.tsx";
import { Conversation, useTalk } from "../components/Talk.tsx";
import { CauldronRoom } from "./CauldronRoom.tsx";
import { KingdomMap } from "./KingdomMap.tsx";

/** You write for the newspaper there, and find its back issues. */
const NEWSPAPER_PLACE = "guexpr";
const QUEST_TIP = t("world.questTip");

type ActionProps = { icon: string; children: ReactNode; kind?: "play" | "quest"; title?: string; disabled?: boolean } & ({ href: string } | { onClick: () => void });

/** Arrow-shaped button of the right-hand menu. */
export function Action({ icon, children, kind, title, disabled = false, ...target }: ActionProps) {
  const className = `action${kind ? ` ${kind}` : ""}`;
  const content = <><img src={`/skin/icon_${icon}.png`} alt="" /><span>{children}</span></>;
  return "href" in target && !disabled
    ? <Link href={target.href} className={className} title={title}>{content}</Link>
    : <button className={className} title={title} disabled={disabled} onClick={"onClick" in target ? target.onClick : undefined}>{content}</button>;
}

export function KingdomPage({ me, refresh, showMap }: { me: Me; refresh: () => Promise<void>; showMap: boolean }) {
  const { data: kingdom, setData: setKingdom, error: loadError, reload } = useApi<Kingdom>("/api/kingdom");
  const { run, busy, error } = useAction();
  const [moving, setMoving] = useState(showMap);
  const talk = useTalk(kingdom);

  if (!kingdom) return <LoadingPage error={loadError} />;

  const act = (url: string, body?: object) =>
    run(async () => {
      setKingdom(await api<Kingdom>("POST", url, body));
      await refresh();
    });
  /** `drink`: first drinks a potion of vigour. */
  const move = (to: string, drink: boolean) => {
    setMoving(false);
    void run(async () => {
      if (drink) await api("POST", "/api/items/use", { item: "Pa" });
      setKingdom(await api<Kingdom>("POST", "/api/move", { to }));
      await refresh();
    });
  };
  const leave = () => {
    const { school, cost } = kingdom.leaving!;
    if (confirm(t("world.leaveConfirm", { school, cost, percent: Math.round(LEAVING_LOSS * 100) }))) void act("/api/school/leave");
  };

  const reloadAll = async () => {
    await Promise.all([reload(), refresh()]);
  };
  /** Acts on the quest, then reloads the kingdom: what comes next often happens on the spot. */
  const actOnQuest = (url: string, body: object) => run(() => api("POST", url, body).finally(reloadAll));

  const { place, energy, maxEnergy, quest } = kingdom;
  const school = kingdom.map.find((p) => p.id === place.id)?.school ?? "gu";
  const cover = talk.start ? (
    <Conversation start={talk.start} place={place.id} username={me.username} onChange={reloadAll} onClose={talk.close} />
  ) : moving ? (
    <KingdomMap kingdom={kingdom} avatar={me.avatar} busy={busy} onMove={move} onVisit={(dialog) => { setMoving(false); void talk.open(dialog); }} onTeleport={(teleporter) => { setMoving(false); void act("/api/teleport", { teleporter }); }} onClose={() => setMoving(false)} />
  ) : null;
  /** The page around the place's image, with the grimoire at the very bottom in the cauldron room. */
  const layout = (stage: ReactNode, book: ReactNode) => (
    <section className="kingdom">
      <div className="here">
        <h1 className="sr-only">{place.name}</h1>
        <Failure text={error || loadError} />
        <Failure text={talk.error} />
        {stage}
        {place.description && <p className={`about school-${school}`}>{place.description}</p>}

        {kingdom.enrolments.length > 0 && (
          <>
            <h2>{t("world.enrolmentsTitle", { count: kingdom.enrolments.length })}</h2>
            <p>{t("world.enrolmentsIntro")}</p>
            <ul className="choices">
              {kingdom.enrolments.map((e) => (
                <li key={e.id}>
                  <button disabled={busy || e.blocked !== null} onClick={() => act("/api/school/join", { school: e.id })}>
                    <span className={`school-mark school-${e.id}`} aria-hidden="true" /> {t("world.joinSchool", { school: e.name })}
                  </button>
                  {e.blocked && <small>{e.blocked}</small>}
                </li>
              ))}
            </ul>
          </>
        )}
        {kingdom.leaving && (
          <p><button className="danger" disabled={busy} onClick={leave}>{t("world.leaveSchool", { school: kingdom.leaving.school, cost: kingdom.leaving.cost })}</button></p>
        )}
      </div>

      <nav className="place-menu" aria-label={t("world.placeMenu")}>
        <div className={`plate school-${school}`}>
          <p className={place.belt ? "magic allowed" : "magic"} title={t(place.belt ? "world.beltAllowed" : "world.beltForbidden")}>
            {t("world.magicItems")} <i aria-hidden="true" /><span className="sr-only">{t(place.belt ? "world.allowed" : "world.forbidden")}</span>
          </p>
          <p className="plate-name"><img src={`/smileys/${school}.gif`} alt="" /> <span title={`${place.region}, ${place.ground}`}>{place.name}</span></p>
        </div>
        {!place.playBlocked && <p className="tube" title={t("world.rareElementsHere")}><RareElements ids={place.rareElements} /></p>}
        <ul>
          <li><Action icon="play" kind="play" href="/jouer" title={me.activePlay ? undefined : t("world.playCost")} disabled={place.playBlocked !== null && !me.activePlay}>{t(me.activePlay ? "common.resume" : "common.play")}</Action>{place.playBlocked && !me.activePlay ? <small>{place.playBlocked}</small> : me.isCup && <small><T id="world.cupNote" values={{ link: (inside) => <Link href="/journal">{inside}</Link> }} /></small>}</li>
          <li><Action icon="move" disabled={busy || talk.start !== null} onClick={() => setMoving(!moving)}>{t(moving ? "world.stayHere" : "world.move")}</Action></li>
          {!place.playBlocked && <li><Action icon="rank" href={`/journal/classement/${place.id}`} title={t("world.placeRanking")}>{t("world.ranking")}</Action></li>}
          {talk.people.map((p) => (
            <li key={p.id} className={p.forQuest ? "for-quest" : undefined}><Action icon="talk" disabled={talk.busy || talk.start !== null} onClick={() => talk.open(p.id)}>{p.forQuest ? t("world.personForQuest", { name: p.name }) : p.name}</Action></li>
          ))}
          {quest?.end?.here && <li><Action icon="quest" kind="quest" title={QUEST_TIP} disabled={busy} onClick={() => actOnQuest("/api/quests/finish", { quest: quest.id })}>{t("world.validateQuest")}</Action></li>}
          {quest?.goals.map((g) => g.action && (
            <li key={g.index}>
              <Action icon="quest" kind="quest" title={QUEST_TIP} disabled={busy || !g.action.possible} onClick={() => actOnQuest("/api/quests/act", { quest: quest.id, goal: g.index })}>{g.action.label}</Action>
              {!g.action.possible && <small><T id="world.questMissing" values={{ link: (inside) => <Link href="/quete">{inside}</Link> }} /></small>}
            </li>
          ))}
          {kingdom.shops.map((s) => <li key={s.id}><Action icon="shop" href={`/boutique/${s.id}`} disabled={s.closed !== null}>{s.name}</Action>{s.closed && <small>{s.closed}</small>}</li>)}
          {place.forum && <li><Action icon="talk" href={`/forum/${place.forum}`}>{t("world.discussForum")}</Action></li>}
          {place.id === NEWSPAPER_PLACE && <li><Action icon="talk" href="/redaction">{t("world.articlesAndAds")}</Action></li>}
          {place.id === NEWSPAPER_PLACE && <li><Action icon="rank" href="/journal/archives">{t("common.journalArchives")}</Action></li>}
          {place.id === WELL_PLACE && <li><Action icon="down" href="/puits">{t("world.goDownWell")}</Action></li>}
          {place.canRest && <li><Action icon="sleep" disabled={busy || energy >= maxEnergy} onClick={() => act("/api/rest")}>{t("world.rest")}</Action></li>}
        </ul>
      </nav>
      {book && <div className="room-book">{book}</div>}
    </section>
  );
  return place.cauldron
    ? <CauldronRoom me={me} refresh={reloadAll} cover={cover}>{layout}</CauldronRoom>
    : layout(cover ?? <Scene place={place.id} />, null);
}

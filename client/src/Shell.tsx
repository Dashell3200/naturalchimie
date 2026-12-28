import type { ReactNode } from "react";
import type { Me, Unread } from "./answers.ts";
import { Avatar } from "./Avatar.tsx";
import { profileOf } from "./community.tsx";
import { Digits } from "./Digits.tsx";
import { t, T } from "./i18n.tsx";
import { changeLanguage, language, LANGUAGES, type LanguageCode } from "./language.ts";
import { Link } from "./router.tsx";
import { hasEternaltwin } from "./signIn.ts";

/** Pages of the original menu. */
const WORLD = [
  { name: t("common.journal"), image: "guildian", href: "/journal" },
  { name: t("common.world"), image: "map", href: "/royaume" },
  { name: "ChouettEX", image: "cex", href: "/boutique/chx" },
  { name: t("common.bank"), image: "bank", href: "/banque" },
  { name: t("common.help"), image: "help", href: "/aide" },
];

/** Frame shared by all pages, taken from the original site. */
export function Shell({ me, unread, onLogout, children }: { me: Me | null; unread: Unread; onLogout: () => void; children: ReactNode }) {
  return (
    <div className="site">
      <header>
        <Link href="/" className="logo"><span>Naturalchimie</span></Link>
        {me && (
          <nav className="world" aria-label={t("common.worldMenu")}>
            {WORLD.map(({ name, image, href }) => <Link key={name} href={href}><img src={`/skin/mainMenu_${image}.png`} alt={name} /></Link>)}
          </nav>
        )}
      </header>
      <div className={me ? "frame" : "frame visitor"}>
        {me && <Player me={me} unread={unread} onLogout={onLogout} />}
        <main className={me?.haunted ? "haunted" : undefined}>{children}</main>
      </div>
      <footer>
        <p>
          <T id="common.credits" values={{
            source: (inside) => <a href="https://github.com/motion-twin/WebGamesArchives">{inside}</a>,
            license: (inside) => <a href={`https://creativecommons.org/licenses/by-nc-sa/4.0/deed.${language.code === "zh" ? "zh-hans" : language.code}`}>{inside}</a>,
          }} />
          <br />
          <label>
            {t("common.language")}{" "}
            <select value={language.code} onChange={(event) => changeLanguage(event.target.value as LanguageCode)}>
              {LANGUAGES.map(({ code, name }) => <option key={code} value={code} lang={code}>{name}</option>)}
            </select>
          </label>
        </p>
      </footer>
    </div>
  );
}

function Player({ me, unread, onLogout }: { me: Me; unread: Unread; onLogout: () => void }) {
  const messages = me.unread + unread.threads;
  const profile = profileOf(me.username);
  return (
    <aside>
      <UserBox me={me} href={profile} />
      <div className="vitals">
        <h2><Link href={profile}>{me.username}</Link></h2>
        <p>{t("common.gradeAndLevel", { grade: me.gradeName, level: me.grade })}{me.school && <><br />{t("common.schoolName", { school: me.school })}</>}</p>
        {me.xpNeeded !== null && <progress value={me.xp} max={me.xpNeeded} aria-label={t("common.experience")} title={t("common.experienceProgress", { xp: me.xp, needed: me.xpNeeded })} />}
        <p className="purse">
          <span title={t("common.pyramCost")}><img src="/skin/pyram.gif" alt="" /> {t("common.pyrams", { count: me.tokens })}</span>
          <span><img src="/skin/kubor.gif" alt="" /> {t("common.purseKubors", { count: me.gold })}</span>
        </p>
        <p title={t("common.moves", { count: me.energy, max: me.maxEnergy })}><Energy me={me} /></p>
        <Link href="/jouer" className="button">{t("common.play")}</Link>
      </div>
      <div className="followed">
        <Link href="/quete" className="scroll"><span>{me.quest ? me.quest.name : t("common.noQuest")}</span></Link>
        {me.quest && <div className="quest-tip">{me.quest.steps.map((step) => <p key={step}>{step}</p>)}</div>}
      </div>
      <nav className="shield" aria-label={t("common.yourPages")}>
        <Link href="/inventaire" className="inventory" title={t("common.inventory")}><span>{t("common.inventory")}</span></Link>
        <Link href={profile} className="base" title={t("common.myProfile")}><span>{t("common.myProfile")}</span></Link>
        <Link href="/grimoire" className="grim" title={t("common.grimoire")}><span>{t("common.grimoire")}</span></Link>
        <Link href="/forum" className="forum-link" title={t("common.forum")}><span>{t("common.forum")}</span></Link>
        <Link href="/classe" className="class-link" title={t("common.class")}><span>{t("common.class")}</span></Link>
      </nav>
      <p className="account">
        <Link href={me.unread && !unread.threads ? "/messages/courrier" : "/messages"} className={messages ? "unread" : undefined}>{messages > 0 ? t("common.unreadMessages", { count: messages }) : t("common.messages")}</Link>{" "}
        {hasEternaltwin && <><Link href="/notifications" className={unread.notifications ? "unread" : undefined}>{unread.notifications > 0 ? t("common.unreadNotifications", { count: unread.notifications }) : t("common.notifications")}</Link>{" "}</>}
        {me.moderator && <Link href="/moderation">{t("common.moderation")}</Link>}{" "}
        {me.admin !== null && <Link href="/admin">{me.admin ? t("common.adminModeOn") : t("common.adminMode")}</Link>}{" "}
        <Link href="/compte">{t("common.account")}</Link> <button className="link" onClick={onLogout}>{t("common.logout")}</button>
      </p>
    </aside>
  );
}

/** Liquid of a vial, among a hundred drawn levels. */
const Gauge = ({ kind, ratio }: { kind: "xp" | "moves"; ratio: number }) => {
  const level = Math.ceil(Math.min(1, ratio) * 100) - 1;
  return level < 0 ? null : <i className={`gauge ${kind}`} style={{ backgroundPosition: `${-50 * (level % 10)}px ${-50 * Math.floor(level / 10)}px` }} />;
};

/** The character in its original frame: kubors, pyrams, experience, grade and moves. */
function UserBox({ me, href }: { me: Me; href: string }) {
  const progress = me.xpNeeded === null ? 1 : me.xp / me.xpNeeded;
  const facts = {
    gold: t("common.kuborsFact", { count: me.gold }),
    token: t("common.pyramsFact", { count: me.tokens }),
    xp: me.xpNeeded === null ? t("common.experienceMax") : t("common.experienceFact", { xp: me.xp, needed: me.xpNeeded }),
    grade: t("common.gradeAndLevel", { grade: me.gradeName, level: me.grade }),
    moves: t("common.movesFact", { count: me.energy, max: me.maxEnergy }),
  };
  return (
    <Link href={href} className="user-box">
      <span className="sr-only">{[me.username, ...Object.values(facts)].join(". ")}.</span>
      {me.faceChosen && <Avatar face={me.avatar} frame="full" alt="" />}
      <span className="user-frame" aria-hidden="true">
        <Gauge kind="xp" ratio={progress} />
        <Gauge kind="moves" ratio={me.energy / me.maxEnergy} />
        <Digits kind="gold" value={me.gold} />
        <Digits kind="token" value={me.tokens} />
        <Digits kind="xp" value={Math.floor(progress * 100)} />
        <Digits kind="moves" value={me.energy} />
        <Digits kind="grade" value={me.grade} />
        {Object.entries(facts).map(([kind, text]) => <b key={kind} className={kind} title={text} />)}
      </span>
    </Link>
  );
}

const Energy = ({ me: { energy, maxEnergy } }: { me: { energy: number; maxEnergy: number } }) => (
  <span className="energy" aria-hidden="true">{Array.from({ length: maxEnergy }, (_, i) => <i key={i} className={i < energy ? "full" : ""} />)}</span>
);

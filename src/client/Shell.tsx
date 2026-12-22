import type { ReactNode } from "react";
import type { Me } from "./api.ts";
import { Avatar } from "./Avatar.tsx";
import { formatNumber, plural } from "./items.tsx";
import { Link } from "./router.tsx";

/** Pages du menu d'origine : une adresse, ou la raison de leur absence. */
const WORLD: { name: string; image: string; href?: string; missing?: string }[] = [
  { name: "Journal", image: "guildian", href: "/journal" },
  { name: "Monde", image: "map", href: "/royaume" },
  { name: "ChouettEX", image: "cex", href: "/boutique/chx" },
  { name: "Banque", image: "bank", missing: "Pas de banque : ce remake est gratuit." },
  { name: "Aide", image: "help", href: "/aide" },
];

/** Cadre commun à toutes les pages, repris du site d'origine. */
export function Shell({ me, onLogout, children }: { me: Me | null; onLogout: () => void; children: ReactNode }) {
  return (
    <div className="site">
      <header>
        <Link href="/" className="logo"><span>Naturalchimie</span></Link>
        {me && (
          <nav className="world" aria-label="Le monde">
            {WORLD.map(({ name, image, href, missing }) =>
              href ? (
                <Link key={name} href={href}><img src={`/skin/mainMenu_${image}.png`} alt={name} /></Link>
              ) : (
                <span key={name} title={missing}><img src={`/skin/mainMenu_${image}.png`} alt={`${name} (bientôt)`} /></span>
              ),
            )}
          </nav>
        )}
      </header>
      <div className={me ? "frame" : "frame visitor"}>
        {me && <Player me={me} onLogout={onLogout} />}
        <main>{children}</main>
      </div>
      <footer>
        <p>
          Remake non commercial, adapté de{" "}
          <a href="https://github.com/motion-twin/WebGamesArchives">Naturalchimie 2 de Motion Twin</a>, sous licence{" "}
          <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.fr">CC BY-NC-SA 4.0</a>.
        </p>
      </footer>
    </div>
  );
}

function Player({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const profile = `/joueur/${encodeURIComponent(me.username)}`;
  return (
    <aside>
      <UserBox me={me} href={profile} />
      <div className="vitals">
        <h2><Link href={profile}>{me.username}</Link></h2>
        <p>{me.gradeName}, niveau {me.grade}{me.school && <><br />École {me.school}</>}</p>
        {me.xpNeeded !== null && <progress value={me.xp} max={me.xpNeeded} aria-label="Expérience" title={`${me.xp} / ${me.xpNeeded} points d'expérience`} />}
        <p className="purse">
          <span title="Chaque partie coûte un pyram"><img src="/skin/pyram.gif" alt="" /> {plural(me.tokens, "pyram")}</span>
          <span><img src="/skin/kubor.gif" alt="" /> {formatNumber(me.gold)} kubors</span>
        </p>
        <p title={`${plural(me.energy, "point")} de déplacement sur ${me.maxEnergy}`}><Energy me={me} /></p>
        <Link href="/jouer" className="button">Jouer</Link>
      </div>
      <div className="followed">
        <Link href="/quete" className="scroll"><span>{me.quest ? me.quest.name : "[aucune quête]"}</span></Link>
        <div className="quest-tip">
          {me.quest ? me.quest.steps.map((step) => <p key={step}>{step}</p>) : <p>Les habitants du royaume ont des quêtes à proposer.</p>}
        </div>
      </div>
      <nav className="shield" aria-label="Vos pages">
        <Link href="/inventaire" className="inventory" title="Inventaire"><span>Inventaire</span></Link>
        <Link href={profile} className="base" title="Mes infos"><span>Mes infos</span></Link>
        <Link href="/grimoire" className="grim" title="Grimoire"><span>Grimoire</span></Link>
        <Link href="/forum" className="forum-link" title="Forum"><span>Forum</span></Link>
        <Link href="/classe" className="class-link" title="Classe"><span>Classe</span></Link>
      </nav>
      <p className="account">
        <Link href="/messages" className={me.unread ? "unread" : undefined}>Messages{me.unread > 0 && ` (${me.unread})`}</Link>{" "}
        {me.moderator && <Link href="/moderation">Modération</Link>}{" "}
        <Link href="/compte">Compte</Link> <button className="link" onClick={onLogout}>Déconnexion</button>
      </p>
    </aside>
  );
}

/** Chiffres dessinés du cadre : hauteur, largeur et position dans user_digits.webp. */
const DIGITS = { gold: [8, 14, 0], token: [7, 14, 14], xp: [6, 11, 28], moves: [6, 11, 39], grade: [10, 18, 50] };

const Digits = ({ kind, value }: { kind: keyof typeof DIGITS; value: number }) => {
  const [width, height, y] = DIGITS[kind];
  return (
    <span className={`digits ${kind}`} style={{ height }}>
      {[...String(value)].map((digit, i) => <i key={i} style={{ width, backgroundPosition: `${-width * Number(digit)}px ${-y}px` }} />)}
    </span>
  );
};

/** Liquide d'une fiole, parmi cent niveaux dessinés. */
const Gauge = ({ kind, ratio }: { kind: "xp" | "moves"; ratio: number }) => {
  const level = Math.ceil(Math.min(1, ratio) * 100) - 1;
  return level < 0 ? null : <i className={`gauge ${kind}`} style={{ backgroundPosition: `${-50 * (level % 10)}px ${-50 * Math.floor(level / 10)}px` }} />;
};

/** Le personnage dans son cadre d'origine : kubors, pyrams, expérience, niveau et déplacements. */
function UserBox({ me, href }: { me: Me; href: string }) {
  const progress = me.xpNeeded === null ? 1 : me.xp / me.xpNeeded;
  const facts = {
    gold: `${formatNumber(me.gold)} kubors, la monnaie du royaume`,
    token: `${plural(me.tokens, "pyram")}, un par partie`,
    xp: me.xpNeeded === null ? "Expérience : niveau maximum" : `Expérience : ${formatNumber(me.xp)} / ${formatNumber(me.xpNeeded)}`,
    grade: `${me.gradeName}, niveau ${me.grade}`,
    moves: `${plural(me.energy, "point")} de déplacement sur ${me.maxEnergy}, pour parcourir le monde`,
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

export const Energy = ({ me: { energy, maxEnergy } }: { me: { energy: number; maxEnergy: number } }) => (
  <span className="energy" aria-hidden="true">{Array.from({ length: maxEnergy }, (_, i) => <i key={i} className={i < energy ? "full" : ""} />)}</span>
);

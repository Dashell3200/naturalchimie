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
  { name: "Aide", image: "help", missing: "L'aide sera écrite plus tard." },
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
      {me.faceChosen && <Link href={profile} className="portrait"><Avatar face={me.avatar} frame="portrait" alt={`Portrait de ${me.username}`} /></Link>}
      <div className="vitals">
        <h2><Link href={profile}>{me.username}</Link></h2>
        <p>{me.gradeName}, niveau {me.grade}{me.school && <><br />École {me.school}</>}</p>
        {me.xpNeeded !== null && <progress value={me.xp} max={me.xpNeeded} aria-label="Expérience" title={`${me.xp} / ${me.xpNeeded} points d'expérience`} />}
        <p className="purse">
          <span title="Chaque partie coûte un pyram"><img src="/skin/pyram.gif" alt="" /> {plural(me.tokens, "pyram")}</span>
          <span><img src="/skin/kubor.gif" alt="" /> {formatNumber(me.gold)} kubors</span>
        </p>
        <p title={`${plural(me.energy, "point")} de déplacement sur ${me.maxEnergy}`}><Energy me={me} /></p>
        <Link href="/" className="button">Jouer</Link>
      </div>
      <Link href="/quete" className={`scroll${me.quest?.ready ? " ready" : ""}`}>
        <span>{me.quest ? me.quest.name : "Aucune quête suivie"}</span>
      </Link>
      <nav className="shield" aria-label="Vos pages">
        <Link href="/inventaire" className="inventory">Inventaire</Link>
        <Link href={profile} className="base">Mes infos</Link>
        <Link href="/grimoire" className="grim">Grimoire</Link>
        <Link href="/chaudron" className="cauldron-link">Chaudron</Link>
        <Link href="/forum" className="forum-link">Forum</Link>
        <Link href="/classe" className="class-link">Classe</Link>
      </nav>
      <p className="account">
        <Link href="/messages" className={me.unread ? "unread" : undefined}>Messages{me.unread > 0 && ` (${me.unread})`}</Link>{" "}
        {me.moderator && <Link href="/moderation">Modération</Link>}{" "}
        <Link href="/compte">Compte</Link> <button className="link" onClick={onLogout}>Déconnexion</button>
      </p>
    </aside>
  );
}

export const Energy = ({ me: { energy, maxEnergy } }: { me: { energy: number; maxEnergy: number } }) => (
  <span className="energy" aria-hidden="true">{Array.from({ length: maxEnergy }, (_, i) => <i key={i} className={i < energy ? "full" : ""} />)}</span>
);

import { useApi } from "../api.ts";
import type { Me, Sponsored } from "@naturalchimie/common/contract.ts";
import { Avatar } from "../Avatar.tsx";
import { PlayerLink } from "../community.tsx";
import { t, T } from "../i18n.tsx";
import { itemImage } from "../items.tsx";
import { LoadingPage } from "../requests.tsx";
import { BackToGame } from "../router.tsx";

export function SponsoredPage({ me }: { me: Me }) {
  const { data, error } = useApi<Sponsored>("/api/sponsored");
  if (!data) return <LoadingPage error={error} />;
  const [, ...others] = data.steps;
  return (
    <section className="page wide">
      <h1>{t("player.sponsored")}</h1>
      <p>{t("player.sponsoredIntro")}</p>
      {data.friends.length === 0 ? <p><em>{t("player.noSponsored")}</em></p> : (
        <ul className="sponsored">
          {data.friends.map((f) => (
            <li key={f.username}>
              <Avatar face={f.avatar} frame="portrait" alt="" />
              <div>
                <PlayerLink name={f.username} />
                <small>{t("player.friendGames", { grade: f.gradeName, count: f.games })}</small>
              </div>
              <span className="owls" title={t("player.owls", { count: data.steps.filter((n) => f.games >= n).length, total: data.steps.length })}>
                {data.steps.map((n) => <img key={n} src={itemImage("GodFather")} alt="" className={f.games >= n ? undefined : "missing"} />)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <h2>{t("player.howToSponsor")}</h2>
      <p>
        <T id="player.sponsorRules" values={{ name: me.username, second: others[0], third: others[1] }} />
      </p>
      <BackToGame />
    </section>
  );
}

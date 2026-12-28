import { useApi } from "../api.ts";
import type { Me, Sponsored } from "../../contract.ts";
import { Avatar } from "../Avatar.tsx";
import { itemImage, plural } from "../items.tsx";
import { BackToGame, Link } from "../router.tsx";

export function SponsoredPage({ me }: { me: Me }) {
  const { data, error } = useApi<Sponsored>("/api/sponsored");
  if (!data) return <section className="page"><p role={error ? "alert" : undefined}>{error || "Chargement…"}</p></section>;
  const [, ...others] = data.steps;
  return (
    <section className="page wide">
      <h1>Vos filleuls</h1>
      <p>Vous pouvez voir ici la liste de tous les joueurs qui ont indiqué votre pseudo comme parrain.</p>
      {data.friends.length === 0 ? <p><em>Hum... Apparemment vous n'avez pas encore d'amis parrainés.</em></p> : (
        <ul className="sponsored">
          {data.friends.map((f) => (
            <li key={f.username}>
              <Avatar face={f.avatar} frame="portrait" alt="" />
              <div>
                <Link href={`/joueur/${encodeURIComponent(f.username)}`}>{f.username}</Link>
                <small>{f.gradeName}, {plural(f.games, "partie")}</small>
              </div>
              <span className="owls" title={`${plural(data.steps.filter((n) => f.games >= n).length, "chouette")} d'or sur ${data.steps.length}`}>
                {data.steps.map((n) => <img key={n} src={itemImage("GodFather")} alt="" className={f.games >= n ? undefined : "missing"} />)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <h2>Comment parrainer ?</h2>
      <p>
        À son inscription, votre ami indique <strong>{me.username}</strong> comme parrain. Vous recevez une <strong>chouette d'or</strong> à la fin de sa première partie,
        puis à la {others.map((n) => `${n}e`).join(" et à la ")}. Chacune fait tourner une fois la roue de la chance, au siège de Chouettex.
      </p>
      <BackToGame />
    </section>
  );
}

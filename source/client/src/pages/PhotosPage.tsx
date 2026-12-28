import { SEASON_DATES } from "@naturalchimie/common/seasonDates.ts";
import { useApi } from "../core/api.ts";
import type { Photo } from "../core/answers.ts";
import { Avatar } from "../components/Avatar.tsx";
import { formatYearly } from "../core/dates.ts";
import { t } from "../core/i18n.tsx";
import { LoadingPage } from "../core/requests.tsx";
import { BackToGame } from "../core/router.tsx";

/** The Christmas album: one photo per appearance and per year. */
export function PhotosPage() {
  const { data: photos, error } = useApi<Photo[]>("/api/photos");
  if (!photos) return <LoadingPage error={error} />;
  return (
    <section className="page wide">
      <h1>{t("player.photos")}</h1>
      {photos.length === 0 && <p>{t("player.emptyAlbum", { from: formatYearly(SEASON_DATES.xmas.from), to: formatYearly(SEASON_DATES.xmas.to) })}</p>}
      <div className="album">
        {photos.map((p) => (
          <figure key={p.id}>
            <ChristmasPhoto avatar={p.avatar} alt={t("player.photoAlt", { year: p.year })} />
            <figcaption>{t("player.christmas", { year: p.year })}{p.won && <strong> {t("player.frontPage")}</strong>}</figcaption>
          </figure>
        ))}
      </div>
      <BackToGame />
    </section>
  );
}

export const ChristmasPhoto = ({ avatar, alt }: { avatar: string; alt: string }) => (
  <div className="photo">
    <Avatar face={avatar} frame="full" alt={alt} />
    <img src="/people/jzpouma-nowelhappy.webp" alt="" />
  </div>
);

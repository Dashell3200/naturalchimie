import { periodOf } from "../../seasonDates.ts";
import { useApi } from "../api.ts";
import type { Photo } from "../../contract.ts";
import { Avatar } from "../Avatar.tsx";
import { LoadingPage } from "../requests.tsx";
import { BackToGame } from "../router.tsx";

/** The Christmas album: one photo per appearance and per year. */
export function PhotosPage() {
  const { data: photos, error } = useApi<Photo[]>("/api/photos");
  if (!photos) return <LoadingPage error={error} />;
  return (
    <section className="page wide">
      <h1>Vos photos avec le Poum Noël</h1>
      {photos.length === 0 && <p>Votre album est vide. Le Poum Noël vous attend à Vostok, {periodOf("xmas")}.</p>}
      <div className="album">
        {photos.map((p) => (
          <figure key={p.id}>
            <ChristmasPhoto avatar={p.avatar} alt={`Votre photo de Noël ${p.year}`} />
            <figcaption>Noël {p.year}{p.won && <strong> À la une du journal !</strong>}</figcaption>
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

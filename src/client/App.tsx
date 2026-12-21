import { useCallback, useEffect, useState } from "react";
import { api, ApiError, messageOf, type Me } from "./api.ts";
import { Account } from "./pages/Account.tsx";
import { PlayPage } from "./pages/Play.tsx";
import { ProfilePage } from "./pages/ProfilePage.tsx";
import { Welcome } from "./pages/Welcome.tsx";
import { Link, navigate, usePath } from "./router.tsx";

export function App() {
  const path = usePath();
  // undefined : chargement ; null : visiteur
  const [me, setMe] = useState<Me | null | undefined>();
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      setMe(await api<Me>("GET", "/api/me"));
      setError("");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setMe(null);
      else setError(messageOf(e));
    }
  }, []);
  useEffect(() => void refresh(), [refresh, path]);

  const logout = async () => {
    try {
      await api("POST", "/api/auth/logout");
      setMe(null);
      navigate("/");
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const profile = /^\/joueur\/([^/]+)$/.exec(path);
  const page = () => {
    if (profile) return <ProfilePage username={decodeURIComponent(profile[1])} />;
    if (me === undefined) return error ? null : <p className="loading">Chargement…</p>;
    if (me === null) return <Welcome onSignedIn={refresh} />;
    if (path === "/compte") return <Account onDeleted={() => { setMe(null); navigate("/"); }} />;
    return <PlayPage me={me} refresh={refresh} />;
  };

  return (
    <>
      <header>
        <Link href="/" className="logo">Naturalchimie</Link>
        {me && (
          <nav>
            <span className="tokens">{me.tokens} pyram{me.tokens > 1 ? "s" : ""}</span>
            <Link href={`/joueur/${me.username}`}>{me.username}</Link>
            <Link href="/compte">Compte</Link>
            <button className="link" onClick={logout}>Déconnexion</button>
          </nav>
        )}
      </header>
      <main>
        {error && <p role="alert" className="error banner">{error} <button className="link" onClick={refresh}>Réessayer</button></p>}
        {page()}
      </main>
      <footer>
        Remake non commercial, adapté de{" "}
        <a href="https://github.com/motion-twin/WebGamesArchives">Naturalchimie 2 de Motion Twin</a>, sous licence{" "}
        <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.fr">CC BY-NC-SA 4.0</a>.
      </footer>
    </>
  );
}

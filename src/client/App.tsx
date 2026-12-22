import { useCallback, useEffect, useState } from "react";
import { api, ApiError, messageOf, type Me } from "./api.ts";
import { Notices } from "./Notices.tsx";
import { Account } from "./pages/Account.tsx";
import { CauldronPage } from "./pages/Cauldron.tsx";
import { ClassesPage } from "./pages/ClassesPage.tsx";
import { ClassPage } from "./pages/ClassPage.tsx";
import { ChooseFacePage } from "./pages/ChooseFacePage.tsx";
import { GrimoirePage } from "./pages/Grimoire.tsx";
import { InventoryPage } from "./pages/Inventory.tsx";
import { JournalPage } from "./pages/JournalPage.tsx";
import { KingdomPage } from "./pages/KingdomPage.tsx";
import { PlayPage } from "./pages/Play.tsx";
import { ProfilePage } from "./pages/ProfilePage.tsx";
import { PublicClassPage } from "./pages/PublicClassPage.tsx";
import { QuestPage } from "./pages/QuestPage.tsx";
import { ShopPage } from "./pages/ShopPage.tsx";
import { Welcome } from "./pages/Welcome.tsx";
import { navigate, usePath } from "./router.tsx";
import { Shell } from "./Shell.tsx";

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
  const shop = /^\/boutique\/(\w+)$/.exec(path);
  const publicClass = /^\/classes\/(\d+)$/.exec(path);
  const ownClass = /^\/classe(?:\/(\w+))?$/.exec(path);
  const page = () => {
    if (profile) return <ProfilePage username={decodeURIComponent(profile[1])} />;
    if (me === undefined) return error ? null : <p className="loading">Chargement…</p>;
    if (me === null) return <Welcome onSignedIn={refresh} />;
    if (path === "/compte") return <Account onDeleted={() => { setMe(null); navigate("/"); }} />;
    if (!me.faceChosen) return <ChooseFacePage onChosen={refresh} />;
    if (path === "/inventaire") return <InventoryPage me={me} />;
    if (path === "/royaume") return <KingdomPage me={me} refresh={refresh} />;
    if (path === "/journal") return <JournalPage />;
    if (path === "/quete") return <QuestPage refresh={refresh} />;
    if (shop) return <ShopPage key={shop[1]} id={shop[1]} refresh={refresh} />;
    if (publicClass) return <PublicClassPage key={publicClass[1]} id={publicClass[1]} me={me} refresh={refresh} />;
    if (ownClass && me.schoolClass) return <ClassPage tab={ownClass[1] ?? ""} me={me} refresh={refresh} />;
    if (ownClass || path === "/classes") return <ClassesPage me={me} refresh={refresh} />;
    if (path === "/chaudron") return <CauldronPage me={me} refresh={refresh} />;
    if (path === "/grimoire") return <GrimoirePage me={me} refresh={refresh} />;
    return <PlayPage me={me} refresh={refresh} />;
  };

  return (
    <Shell me={me ?? null} onLogout={logout}>
      {error && <p role="alert" className="error banner">{error} <button className="link" onClick={refresh}>Réessayer</button></p>}
      {page()}
      <Notices />
    </Shell>
  );
}

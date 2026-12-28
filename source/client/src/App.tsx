import { useCallback, useEffect, useState } from "react";
import { api, ApiError, messageOf } from "./core/api.ts";
import { t } from "./core/i18n.tsx";
import type { Me } from "./core/answers.ts";
import { Notices } from "./components/Notices.tsx";
import { PageBoundary } from "./components/PageBoundary.tsx";
import { AdminPage } from "./pages/AdminPage.tsx";
import { Account } from "./pages/Account.tsx";
import { ClassesPage } from "./pages/ClassesPage.tsx";
import { ClassPage } from "./pages/ClassPage.tsx";
import { ChooseFacePage } from "./pages/ChooseFacePage.tsx";
import { CommunityPage, CommunityTopicPage } from "./pages/CommunityPage.tsx";
import { ForumPage, ForumsPage, TopicPage } from "./pages/ForumPage.tsx";
import { BankPage } from "./pages/BankPage.tsx";
import { GrimoirePage } from "./pages/Grimoire.tsx";
import { HelpPage } from "./pages/HelpPage.tsx";
import { InventoryPage } from "./pages/Inventory.tsx";
import { JournalPage } from "./pages/JournalPage.tsx";
import { KingdomPage } from "./pages/KingdomPage.tsx";
import { MessagesPage } from "./pages/MessagesPage.tsx";
import { ModerationPage } from "./pages/ModerationPage.tsx";
import { NotificationsPage } from "./pages/NotificationsPage.tsx";
import { PhotosPage } from "./pages/PhotosPage.tsx";
import { PlayPage } from "./pages/Play.tsx";
import { PressPage } from "./pages/PressPage.tsx";
import { ProfilePage } from "./pages/ProfilePage.tsx";
import { PublicClassPage } from "./pages/PublicClassPage.tsx";
import { QuestPage } from "./pages/QuestPage.tsx";
import { ShopPage } from "./pages/ShopPage.tsx";
import { SponsoredPage } from "./pages/SponsoredPage.tsx";
import { Welcome } from "./pages/Welcome.tsx";
import { WellPage } from "./pages/WellPage.tsx";
import { WheelPage } from "./pages/WheelPage.tsx";
import { useAction } from "./core/requests.tsx";
import { navigate, usePath } from "./core/router.tsx";
import { Shell } from "./components/Shell.tsx";
import { useUnread } from "./core/unread.ts";

export function App() {
  const path = usePath();
  // undefined: loading; null: visitor
  const [me, setMe] = useState<Me | null | undefined>();
  const { run, error, setError } = useAction();

  const refresh = useCallback(async () => {
    try {
      setMe(await api<Me>("GET", "/api/me"));
      setError("");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setMe(null);
      else setError(messageOf(e));
    }
  }, [setError]);
  useEffect(() => void refresh(), [refresh, path]);

  const { unread, recount } = useUnread(Boolean(me), path);

  const logout = () =>
    run(async () => {
      await api("POST", "/api/auth/logout");
      setMe(null);
      navigate("/");
    });

  const profile = /^\/joueur\/([^/]+)$/.exec(path);
  const help = /^\/aide(?:\/(\w+))?$/.exec(path);
  const shop = /^\/boutique\/(\w+)$/.exec(path);
  const publicClass = /^\/classes\/(\d+)$/.exec(path);
  const ownClass = /^\/classe(?:\/(\w+))?$/.exec(path);
  const journal = /^\/journal(?:\/(\w+)(?:\/([\w-]+))?)?$/.exec(path);
  const forum = /^\/forum\/(\w+)$/.exec(path);
  const shared = /^\/forum\/eternaltwin\/(sujet\/)?([0-9a-f-]+)$/.exec(path);
  const topic = /^\/discussion\/(\d+)$/.exec(path);
  const messages = /^\/messages(?:\/([\w-]+)(?:\/([^/]+))?)?$/.exec(path);
  const page = () => {
    if (profile) return <ProfilePage username={decodeURIComponent(profile[1])} me={me ?? null} refresh={refresh} />;
    if (help) return <HelpPage id={help[1] ?? "game"} />;
    if (me === undefined) return error ? null : <p className="loading">{t("common.loading")}</p>;
    if (me === null) return <Welcome onSignedIn={refresh} />;
    if (path === "/compte") return <Account onDeleted={() => { setMe(null); navigate("/"); }} />;
    if (!me.faceChosen) return <ChooseFacePage onChosen={refresh} />;
    if (path === "/inventaire") return <InventoryPage />;
    if (path === "/jouer") return <PlayPage me={me} refresh={refresh} />;
    if (path === "/photos") return <PhotosPage />;
    if (journal) return <JournalPage key={journal[1] === "classement" ? path : ""} me={me} tab={journal[1] ?? "une"} detail={journal[2] ?? ""} />;
    if (path === "/redaction") return <PressPage me={me} refresh={refresh} />;
    if (path === "/forum") return <ForumsPage />;
    if (shared) return shared[1] ? <CommunityTopicPage key={shared[2]} id={shared[2]} /> : <CommunityPage key={shared[2]} id={shared[2]} />;
    if (forum) return <ForumPage key={forum[1]} id={forum[1]} />;
    if (topic) return <TopicPage key={topic[1]} id={topic[1]} />;
    if (messages) return <MessagesPage tab={messages[1] ?? ""} to={decodeURIComponent(messages[2] ?? "")} me={me} refresh={refresh} recount={recount} />;
    if (path === "/notifications") return <NotificationsPage recount={recount} />;
    if (path === "/moderation") return <ModerationPage />;
    if (path === "/quete") return <QuestPage refresh={refresh} />;
    if (shop) return <ShopPage key={shop[1]} id={shop[1]} refresh={refresh} />;
    if (publicClass) return <PublicClassPage key={publicClass[1]} id={publicClass[1]} me={me} refresh={refresh} />;
    if (ownClass && me.schoolClass) return <ClassPage tab={ownClass[1] ?? ""} me={me} refresh={refresh} />;
    if (ownClass || path === "/classes") return <ClassesPage me={me} refresh={refresh} />;
    if (path === "/banque") return <BankPage me={me} />;
    if (path === "/admin" && me.admin !== null) return <AdminPage refresh={refresh} />;
    if (path === "/puits") return <WellPage refresh={refresh} />;
    if (path === "/roue") return <WheelPage me={me} refresh={refresh} />;
    if (path === "/filleuls") return <SponsoredPage me={me} />;
    if (path === "/grimoire") return <GrimoirePage />;
    return <KingdomPage key={path} me={me} refresh={refresh} showMap={path === "/royaume"} />;
  };

  return (
    <Shell me={me ?? null} unread={unread} onLogout={logout}>
      {error && <p role="alert" className="error banner">{error} <button className="link" onClick={refresh}>{t("common.retry")}</button></p>}
      <Notices><PageBoundary path={path} page={page} /></Notices>
    </Shell>
  );
}

import { useEffect, useState, type AnchorHTMLAttributes } from "react";
import { t } from "./i18n.tsx";

const listeners = new Set<() => void>();

/** True if the page has just been opened through a link, false if it is reloaded or reached again through history. */
export function justOpened(): boolean {
  const opened = history.state === "opened";
  history.replaceState(null, "");
  return opened;
}

/** `replace`: the current page must not stay in history. */
export function navigate(path: string, { replace = false } = {}) {
  history[replace ? "replaceState" : "pushState"]("opened", "", path);
  scrollTo(0, 0);
  listeners.forEach((notify) => notify());
}

export function usePath() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const update = () => setPath(location.pathname);
    listeners.add(update);
    addEventListener("popstate", update);
    return () => {
      listeners.delete(update);
      removeEventListener("popstate", update);
    };
  }, []);
  return path;
}

export function Link({ href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigate(href);
      }}
    />
  );
}

/** Arrow at the bottom of the page, which leads back to the place where the player is. */
export const BackToGame = () => <Link href="/" className="back-to-game">{t("common.backToGame")}</Link>;

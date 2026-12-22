import { useEffect, useState, type AnchorHTMLAttributes } from "react";

const listeners = new Set<() => void>();

/** Vrai si la page vient d'être ouverte par un lien, faux si elle est rechargée ou retrouvée par l'historique. */
export function justOpened(): boolean {
  const opened = history.state === "opened";
  history.replaceState(null, "");
  return opened;
}

/** `replace` : la page actuelle ne doit pas rester dans l'historique. */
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

/** Flèche du bas de page, qui ramène au lieu où se trouve le joueur. */
export const BackToGame = () => <Link href="/" className="back-to-game">Retour en jeu</Link>;

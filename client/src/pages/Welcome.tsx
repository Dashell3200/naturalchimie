import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { pick } from "../random.ts";
import { MAX_USERNAME, USERNAME_PATTERN } from "@naturalchimie/common/limits.ts";
import { api } from "../api.ts";
import type { SignIn } from "../answers.ts";
import { t, T } from "../i18n.tsx";
import { useAction, Failure } from "../requests.tsx";

/** Kept out of the production build, form and code alike: the condition is false there, and the import disappears with it. */
const PasswordForm = import.meta.env.MODE === "development" ? lazy(() => import("../dev/PasswordForm.tsx")) : null;

/** A trial without an Eternaltwin server only has passwords. */
const hasEternaltwin = import.meta.env.VITE_PASSWORD_ONLY !== "1";

/** How the last attempt ended, as the server wrote it in the address. The address is then cleaned. */
function readOutcome(): string {
  const outcome = new URLSearchParams(location.search).get("connexion");
  if (outcome) history.replaceState(null, "", location.pathname);
  return outcome === "refus" ? t("account.signInRefused") : outcome ? t("account.signInFailed") : "";
}

/** Original home page: the presentation of the game, and a play that plays by itself. */
export function Welcome({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const [outcome] = useState(readOutcome);
  const [signingIn, setSigningIn] = useState(outcome !== "");
  return (
    <div className="intro">
      <h1 className="sr-only">Naturalchimie</h1>
      {signingIn ? (
        <SignInPanel outcome={outcome} onBack={() => setSigningIn(false)} onSignedIn={onSignedIn} />
      ) : (
        <>
          <div className="intro-body">
            <div className="intro-text">
              <p><T id="account.introHook" /></p>
              <ul>
                <li><T id="account.introModes" /></li>
                <li><T id="account.introBonuses" /></li>
                <li><T id="account.introQuests" /></li>
                <li><T id="account.introSchools" /></li>
                <li><T id="account.introPlaces" /></li>
              </ul>
              <p><T id="account.introCall" /></p>
            </div>
            <Demo />
          </div>
          <button className="play-button" onClick={() => setSigningIn(true)}>{t("account.playNow")}</button>
          <button className="login-link link" onClick={() => setSigningIn(true)}>{t("account.haveAccount")}</button>
        </>
      )}
    </div>
  );
}

const PLACES = ["gmprai", "guexpr", "jzcata", "sktupu"];
/** Characters and lines of the original animation (BotText.hx). Those of `ANYONE` go to everyone. */
const ANYONE = [
  t("account.lineAnyone1"),
  t("account.lineAnyone2"),
  t("account.lineAnyone3"),
  t("account.lineAnyone4"),
];
const SPEAKERS = [
  { id: "jz", lines: [t("account.lineJz1"), t("account.lineJz2"), t("account.lineJz3")] },
  { id: "ap", lines: [t("account.lineAp1"), t("account.lineAp2"), t("account.lineAp3")] },
  { id: "gm", lines: [t("account.lineGm1"), t("account.lineGm2"), t("account.lineGm3")] },
  { id: "sk", lines: [t("account.lineSk1"), t("account.lineSk2"), t("account.lineSk3")] },
];
const TURN = 9000;

function Demo() {
  const host = useRef<HTMLDivElement>(null);
  const [place] = useState(() => pick(PLACES));
  const [turn, setTurn] = useState(() => Math.floor(Math.random() * 28));

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let stop: (() => void) | undefined;
    let active = true;
    // Loaded separately: the rendering engine is heavy, and the text must show right away.
    import("../game/demo.ts").then(({ playDemo }) => { if (active) stop = playDemo(host.current!, place); }, () => {});
    const timer = setInterval(() => setTurn((n) => n + 1), TURN);
    return () => {
      active = false;
      clearInterval(timer);
      stop?.();
    };
  }, []);

  const { id, lines } = SPEAKERS[turn % SPEAKERS.length];
  const said = [...lines, ...ANYONE];
  const line = said[Math.floor(turn / SPEAKERS.length) % said.length];
  return (
    <div className="demo" aria-hidden="true">
      <div className="demo-board">
        <div ref={host} className="board" />
      </div>
      <img key={id} className="speaker" src={`/people/demo-${id}.webp`} alt="" />
      <p key={turn} className="speech">{line}</p>
    </div>
  );
}

function SignInPanel({ outcome, onBack, onSignedIn }: { outcome: string; onBack: () => void; onSignedIn: () => Promise<void> }) {
  const { run, busy, error } = useAction();
  const [sponsor, setSponsor] = useState("");

  const leave = async (event: FormEvent) => {
    event.preventDefault();
    await run(async () => {
      const { url } = await api<SignIn>("POST", "/api/auth/start", sponsor ? { sponsor } : {});
      location.assign(url);
    });
  };

  return (
    <div className="panel">
      <form className="form" onSubmit={leave}>
        {hasEternaltwin && <p>{t("account.signInHint")}</p>}
        <label>
          {t("account.sponsor")}
          <input value={sponsor} onChange={(event) => setSponsor(event.target.value)} maxLength={MAX_USERNAME} pattern={USERNAME_PATTERN.source} autoComplete="off" />
          <small>{t("account.sponsorHint")}</small>
        </label>
        <Failure text={error || outcome} />
        {hasEternaltwin && <button className="primary" disabled={busy} autoFocus>{t("account.signInWith")}</button>}
        <p className="form-links"><button type="button" className="link" onClick={onBack}>{t("common.back")}</button></p>
      </form>
      {PasswordForm && <Suspense><PasswordForm sponsor={sponsor} onSignedIn={onSignedIn} /></Suspense>}
    </div>
  );
}

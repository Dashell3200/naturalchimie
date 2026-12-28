import { useEffect, useRef, useState, type FormEvent } from "react";
import { pick } from "../random.ts";
import { MAX_EMAIL, MAX_PASSWORD, MAX_USERNAME, MIN_PASSWORD, MIN_USERNAME, USERNAME_PATTERN } from "@naturalchimie/common/limits.ts";
import { api } from "../api.ts";
import { t, T } from "../i18n.tsx";
import { useAction, Failure } from "../requests.tsx";

type Mode = "register" | "login";

/** Original home page: the presentation of the game, and a play that plays by itself. */
export function Welcome({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const [mode, setMode] = useState<Mode | null>(null);
  return (
    <div className="intro">
      <h1 className="sr-only">Naturalchimie</h1>
      {mode ? (
        <SignIn key={mode} mode={mode} onMode={setMode} onSignedIn={onSignedIn} />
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
          <button className="play-button" onClick={() => setMode("register")}>{t("account.playNow")}</button>
          <button className="login-link link" onClick={() => setMode("login")}>{t("account.haveAccount")}</button>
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

function SignIn({ mode, onMode, onSignedIn }: { mode: Mode; onMode: (mode: Mode | null) => void; onSignedIn: () => Promise<void> }) {
  const { run, busy, error } = useAction();
  const isNew = mode === "register";

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    await run(async () => {
      await api("POST", `/api/auth/${mode}`, values);
      await onSignedIn();
    });
  };

  return (
    <form className="panel form" onSubmit={submit}>
      <h2>{isNew ? t("account.createAccount") : t("account.signIn")}</h2>
      {isNew ? (
        <>
          <label>
            {t("account.username")}
            <input name="username" required autoFocus pattern={USERNAME_PATTERN.source} autoComplete="username" />
            <small>{t("account.usernameHint", { min: MIN_USERNAME, max: MAX_USERNAME })}</small>
          </label>
          <label>
            {t("account.email")}
            <input name="email" type="email" required maxLength={MAX_EMAIL} autoComplete="email" />
            <small>{t("account.emailHint")}</small>
          </label>
        </>
      ) : (
        <label>
          {t("account.login")}
          <input name="login" required autoFocus maxLength={MAX_EMAIL} autoComplete="username" />
        </label>
      )}
      <label>
        {t("account.password")}
        <input name="password" type="password" required minLength={isNew ? MIN_PASSWORD : undefined} maxLength={MAX_PASSWORD} autoComplete={isNew ? "new-password" : "current-password"} />
        {isNew && <small>{t("account.passwordHint", { min: MIN_PASSWORD })}</small>}
      </label>
      {isNew && (
        <label>
          {t("account.sponsor")}
          <input name="sponsor" maxLength={MAX_USERNAME} autoComplete="off" />
          <small>{t("account.sponsorHint")}</small>
        </label>
      )}
      <Failure text={error} />
      <button className="primary" disabled={busy}>{isNew ? t("account.createMine") : t("account.signMeIn")}</button>
      <p className="form-links">
        <button type="button" className="link" onClick={() => onMode(isNew ? "login" : "register")}>{isNew ? t("account.haveAccount") : t("account.noAccount")}</button>{" "}
        <button type="button" className="link" onClick={() => onMode(null)}>{t("common.back")}</button>
      </p>
    </form>
  );
}

import { useEffect, useRef, useState, type FormEvent } from "react";
import { pick } from "../random.ts";
import { MAX_EMAIL, MAX_PASSWORD, MAX_USERNAME, MIN_PASSWORD, MIN_USERNAME, USERNAME_PATTERN } from "../../limits.ts";
import { api } from "../api.ts";
import { useAction, Failure } from "../requests.tsx";

type Mode = "register" | "login";

/** Page d'accueil d'origine : la présentation du jeu, et une partie qui se joue toute seule. */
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
              <p>Naturalchimie, le <strong>jeu de réflexion</strong> que vous ne lâcherez pas de sitôt !</p>
              <ul>
                <li><strong>5 modes de jeu</strong> inédits</li>
                <li>plus de <strong>20 bonus</strong> déjantés</li>
                <li><strong>170 quêtes</strong> à accomplir</li>
                <li><strong>4 écoles</strong> d'alchimie</li>
                <li><strong>40 lieux et 50 personnages</strong> à découvrir !</li>
              </ul>
              <p><strong>Partez à l'aventure</strong> et devenez le plus grand alchimiste du royaume !</p>
            </div>
            <Demo />
          </div>
          <button className="play-button" onClick={() => setMode("register")}>jouer</button>
          <button className="login-link link" onClick={() => setMode("login")}>J'ai déjà un compte</button>
        </>
      )}
    </div>
  );
}

const PLACES = ["gmprai", "guexpr", "jzcata", "sktupu"];
/** Personnages et répliques de l'animation d'origine (BotText.hx). Celles de `ANYONE` vont à tous. */
const ANYONE = [
  "L'alchimie c'est comme le saucisson, difficile de ne pas en reprendre une petite tranche.",
  "Aventure, réflexion, suspense, sales blagues... Tout ça dans un seul jeu !",
  "Naturalchimie, le jeu de réflexion qui ne donne pas mal à la tête !",
  "Faire du sport c'est bon pour la santé, Naturalchimie aussi !",
];
const SPEAKERS = [
  { id: "jz", lines: ["Depuis que j'ai essayé Naturalchimie, la vie est belle, le soleil brille et je suis à l'aise en société !", "Quitte à passer le temps sur internet, autant jouer à Naturalchimie.", "Naturalchimie, c'est aussi 250 recettes à collectionner pour combiner les éléments du jeu !"] },
  { id: "ap", lines: ["Assembler les éléments 3 par 3 ? Mmmmh, ça a l'air facile...", "Élu meilleur jeu web de l'année par ses créateurs ! Oui messieurs dames !", "Ici, un bel exemple de partie en cours. Avec un magnifique décor dans le fond et des éléments à assembler de toute beauté..."] },
  { id: "gm", lines: ["On est plus de 40 personnages dans ce jeu ! Mais franchement, c'est moi le plus beau...", "Répétez après moi : NA - TU - RAL - CHI - MIE !", "Chagrin d'amour ? Stress au travail ? Une petite partie de Naturalchimie et ça repart !"] },
  { id: "sk", lines: ["Joueur occasionnel ou pro des classements, on a de quoi satisfaire tout le monde !", "En plus, l'inscription est gratuite et super rapide.", "Ras le bol de sauver des princesses et de tuer des monstres ? Essayez Naturalchimie !"] },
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
    // Chargé à part : le moteur de rendu est lourd, et le texte doit s'afficher tout de suite.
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
      <h2>{isNew ? "Créer un compte" : "Se connecter"}</h2>
      {isNew ? (
        <>
          <label>
            Pseudo
            <input name="username" required autoFocus pattern={USERNAME_PATTERN.source} autoComplete="username" />
            <small>{MIN_USERNAME} à {MAX_USERNAME} lettres, chiffres, tirets, sans accent. Visible par tous.</small>
          </label>
          <label>
            Adresse e-mail
            <input name="email" type="email" required maxLength={MAX_EMAIL} autoComplete="email" />
            <small>Jamais affichée aux autres joueurs.</small>
          </label>
        </>
      ) : (
        <label>
          Pseudo ou adresse e-mail
          <input name="login" required autoFocus maxLength={MAX_EMAIL} autoComplete="username" />
        </label>
      )}
      <label>
        Mot de passe
        <input name="password" type="password" required minLength={isNew ? MIN_PASSWORD : undefined} maxLength={MAX_PASSWORD} autoComplete={isNew ? "new-password" : "current-password"} />
        {isNew && <small>{MIN_PASSWORD} caractères au minimum.</small>}
      </label>
      {isNew && (
        <label>
          Votre parrain
          <input name="sponsor" maxLength={MAX_USERNAME} autoComplete="off" />
          <small>Facultatif : le pseudo du joueur qui vous a fait découvrir le jeu.</small>
        </label>
      )}
      <Failure text={error} />
      <button className="primary" disabled={busy}>{isNew ? "Créer mon compte" : "Me connecter"}</button>
      <p className="form-links">
        <button type="button" className="link" onClick={() => onMode(isNew ? "login" : "register")}>{isNew ? "J'ai déjà un compte" : "Je n'ai pas encore de compte"}</button>{" "}
        <button type="button" className="link" onClick={() => onMode(null)}>Retour</button>
      </p>
    </form>
  );
}

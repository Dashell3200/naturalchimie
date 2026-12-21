import { useState, type FormEvent } from "react";
import { api, messageOf } from "../api.ts";
import { itemImage } from "../items.tsx";

export function Welcome({ onSignedIn }: { onSignedIn: () => void }) {
  const [mode, setMode] = useState<"register" | "login">("register");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isNew = mode === "register";

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("POST", `/api/auth/${mode}`, Object.fromEntries(new FormData(event.currentTarget)));
      onSignedIn();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };

  return (
    <div className="welcome">
      <section>
        <h1>Trois éléments identiques, une transmutation</h1>
        <p>Assemblez les éléments pour remonter la chaîne alchimique, de la potion verte à la pépite d'or.</p>
        <div className="recipe" aria-hidden="true">
          {[0, 0, 0].map((id, i) => <img key={i} src={itemImage(`Elt(${id})`)} alt="" />)}
          <span>→</span>
          <img src={itemImage("Elt(1)")} alt="" />
        </div>
      </section>

      <form key={mode} className="panel form" onSubmit={submit}>
        <h2>{isNew ? "Créer un compte" : "Se connecter"}</h2>
        {isNew ? (
          <>
            <label>
              Pseudo
              <input name="username" required pattern="[A-Za-z0-9_\-]{3,20}" autoComplete="username" />
              <small>3 à 20 lettres, chiffres, tirets, sans accent. Visible par tous.</small>
            </label>
            <label>
              Adresse e-mail
              <input name="email" type="email" required maxLength={254} autoComplete="email" />
              <small>Jamais affichée aux autres joueurs.</small>
            </label>
          </>
        ) : (
          <label>
            Pseudo ou adresse e-mail
            <input name="login" required maxLength={254} autoComplete="username" />
          </label>
        )}
        <label>
          Mot de passe
          <input name="password" type="password" required minLength={isNew ? 10 : undefined} maxLength={200} autoComplete={isNew ? "new-password" : "current-password"} />
          {isNew && <small>10 caractères au minimum.</small>}
        </label>
        {error && <p role="alert" className="error">{error}</p>}
        <button className="primary" disabled={busy}>{isNew ? "Créer mon compte" : "Me connecter"}</button>
        <button type="button" className="link" onClick={() => { setMode(isNew ? "login" : "register"); setError(""); }}>
          {isNew ? "J'ai déjà un compte" : "Je n'ai pas encore de compte"}
        </button>
      </form>
    </div>
  );
}

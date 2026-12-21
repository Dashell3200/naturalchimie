import { useState, type FormEvent } from "react";
import { api, messageOf } from "../api.ts";

export function Account({ onDeleted }: { onDeleted: () => void }) {
  const [error, setError] = useState("");

  const remove = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get("password");
    if (!confirm("Supprimer définitivement votre compte et toutes vos parties ?")) return;
    try {
      await api("DELETE", "/api/me", { password });
      onDeleted();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <section className="panel page">
      <h1>Mon compte</h1>
      <h2>Mes données</h2>
      <p><a href="/api/me/export" download>Télécharger mes données</a> (fichier JSON)</p>
      <h2>Supprimer mon compte</h2>
      <p>Votre compte, vos parties et vos scores seront effacés. Cette action est définitive.</p>
      <form className="form" onSubmit={remove}>
        <label>
          Mot de passe
          <input name="password" type="password" required maxLength={200} autoComplete="current-password" />
        </label>
        {error && <p role="alert" className="error">{error}</p>}
        <button className="danger">Supprimer mon compte</button>
      </form>
    </section>
  );
}

import type { FormEvent } from "react";
import { MAX_PASSWORD } from "../../limits.ts";
import { api } from "../api.ts";
import { useAction, Failure } from "../requests.tsx";

export function Account({ onDeleted }: { onDeleted: () => void }) {
  const { run, error } = useAction();

  const remove = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get("password");
    if (!confirm("Supprimer définitivement votre compte et toutes vos parties ?")) return;
    await run(async () => {
      await api("DELETE", "/api/me", { password });
      onDeleted();
    });
  };

  return (
    <section className="page">
      <h1>Mon compte</h1>
      <h2>Mes données</h2>
      <p><a href="/api/me/export" download>Télécharger mes données</a> (fichier JSON)</p>
      <h2>Supprimer mon compte</h2>
      <p>Votre compte, vos parties et vos scores seront effacés. Cette action est définitive.</p>
      <form className="form" onSubmit={remove}>
        <label>
          Mot de passe
          <input name="password" type="password" required maxLength={MAX_PASSWORD} autoComplete="current-password" />
        </label>
        <Failure text={error} />
        <button className="danger">Supprimer mon compte</button>
      </form>
    </section>
  );
}

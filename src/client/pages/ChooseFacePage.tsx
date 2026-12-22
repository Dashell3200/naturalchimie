import { useState } from "react";
import { START_CHOICES } from "../../avatarParts.ts";
import { api, messageOf } from "../api.ts";
import { Avatar } from "../Avatar.tsx";

// Dans l'ordre des dessins du jeu d'origine : deux genres pour chacune des trois familles.
const CHARACTERS = 6;
const UNIFORM = [19, 20, 21];
/** Parties tirées au hasard ensemble, comme dans l'éditeur d'origine. */
const GROUPS = [
  { name: "Visage", parts: [8, 9, 10, 11, 16, 18] },
  { name: "Coiffure", parts: [7, 17] },
  { name: "Haut", parts: [12, 22, 4, ...UNIFORM] },
  { name: "Bas", parts: [13, 23, 24] },
  { name: "Silhouette", parts: [1] },
  { name: "Décor", parts: [26] },
];

const pick = <T,>(values: T[]) => values[Math.floor(Math.random() * values.length)];
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i);

function reroll(face: number[], parts: number[]): number[] {
  const next = [...face];
  for (const part of parts) {
    // Une autre valeur que l'actuelle, et trois couleurs d'uniforme différentes entre elles.
    const taken = UNIFORM.includes(part) ? UNIFORM.filter((p) => p < part).map((p) => next[p]) : [face[part]];
    next[part] = pick(upTo(START_CHOICES[part]).filter((v) => !taken.includes(v)));
  }
  return next;
}
const ALL_PARTS = GROUPS.flatMap((g) => g.parts);
const newFaces = () =>
  upTo(CHARACTERS).map((character) => reroll(START_CHOICES.map((_, part) => (part === 0 ? character : 0)), ALL_PARTS));

export function ChooseFacePage({ onChosen }: { onChosen: () => Promise<void> }) {
  const [faces, setFaces] = useState(newFaces);
  const [chosen, setChosen] = useState(() => pick(upTo(CHARACTERS)));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await api("POST", "/api/me/face", { face: faces[chosen] });
      await onChosen();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };

  return (
    <section className="page wide">
      <h1>Choisissez votre personnage</h1>
      <p>Prenez votre temps : ensuite, seules certaines recettes du chaudron changeront votre apparence. L'uniforme prendra les couleurs de votre école.</p>
      <div className="choose-face">
        <Avatar face={faces[chosen].join(".")} frame="full" alt="Votre personnage" />
        <div>
          <div className="faces" role="group" aria-label="Personnages">
            {faces.map((face, i) => (
              <button key={i} aria-pressed={i === chosen} onClick={() => setChosen(i)}>
                <Avatar face={face.join(".")} frame="portrait" alt={`Personnage ${i + 1}`} />
              </button>
            ))}
          </div>
          <h2>Changer au hasard</h2>
          <div className="tries">
            {GROUPS.map(({ name, parts }) => (
              <button key={name} onClick={() => setFaces(faces.with(chosen, reroll(faces[chosen], parts)))}>{name}</button>
            ))}
            <button onClick={() => setFaces(newFaces())}>Tout</button>
          </div>
          {error && <p role="alert" className="error">{error}</p>}
          <button className="primary" disabled={busy} onClick={save}>Garder ce personnage</button>
        </div>
      </div>
    </section>
  );
}

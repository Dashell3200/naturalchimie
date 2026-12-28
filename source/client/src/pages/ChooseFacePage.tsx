import { useState } from "react";
import { START_CHOICES } from "@naturalchimie/common/avatarParts.ts";
import { api } from "../core/api.ts";
import { Avatar } from "../components/Avatar.tsx";
import { t } from "../core/i18n.tsx";
import { pick } from "../utils/random.ts";
import { useAction, Failure } from "../core/requests.tsx";

// In the order of the original game's drawings: two genders for each of the three families.
const CHARACTERS = 6;
const UNIFORM = [19, 20, 21];
/** Parts drawn at random together, as in the original editor. */
const GROUPS = [
  { name: t("player.partFace"), parts: [8, 9, 10, 11, 16, 18] },
  { name: t("player.partHair"), parts: [7, 17] },
  { name: t("player.partTop"), parts: [12, 22, 4, ...UNIFORM] },
  { name: t("player.partBottom"), parts: [13, 23, 24] },
  { name: t("player.partBody"), parts: [1] },
  { name: t("player.partScenery"), parts: [26] },
];

const upTo = (n: number) => Array.from({ length: n }, (_, i) => i);

function reroll(face: number[], parts: number[]): number[] {
  const next = [...face];
  for (const part of parts) {
    // A value other than the current one, and three uniform colours different from each other.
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
  const { run, busy, error } = useAction();

  const save = () =>
    run(async () => {
      await api("POST", "/api/me/face", { face: faces[chosen] });
      await onChosen();
    });

  return (
    <section className="page wide">
      <h1>{t("player.chooseCharacter")}</h1>
      <p>{t("player.chooseCharacterIntro")}</p>
      <div className="choose-face">
        <Avatar face={faces[chosen].join(".")} frame="full" alt={t("player.yourCharacter")} />
        <div>
          <div className="faces" role="group" aria-label={t("player.characters")}>
            {faces.map((face, i) => (
              <button key={i} aria-pressed={i === chosen} onClick={() => setChosen(i)}>
                <Avatar face={face.join(".")} frame="portrait" alt={t("player.characterNumber", { number: i + 1 })} />
              </button>
            ))}
          </div>
          <h2>{t("player.shuffle")}</h2>
          <div className="tries">
            {GROUPS.map(({ name, parts }) => (
              <button key={name} onClick={() => setFaces(faces.with(chosen, reroll(faces[chosen], parts)))}>{name}</button>
            ))}
            <button onClick={() => setFaces(newFaces())}>{t("player.shuffleAll")}</button>
          </div>
          <Failure text={error} />
          <button className="primary" disabled={busy} onClick={save}>{t("player.keepCharacter")}</button>
        </div>
      </div>
    </section>
  );
}

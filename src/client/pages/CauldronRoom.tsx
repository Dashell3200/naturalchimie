import { useEffect, useRef, useState, type ReactNode } from "react";
import { CAULDRON_PLACE } from "../../landmarks.ts";
import { avatarUrl } from "../../avatarParts.ts";
import { api, messageOf, useApi } from "../api.ts";
import type { Bag, CauldronOutcome, DialogView, Grimoire, KnownRecipe, Me } from "../../contract.ts";
import { Book, hasAll } from "../Book.tsx";
import { CauldronStage, useCauldron } from "../cauldron/Cauldron.tsx";
import { loadImage } from "../cauldron/sheet.ts";
import { itemInfo, ownedIngredients } from "../items.tsx";
import { Failure } from "../requests.tsx";
import { Conversation } from "../Talk.tsx";

type Props = {
  me: Me;
  refresh: () => Promise<void>;
  /** Conversation ou carte montrée à la place du chaudron. */
  cover: ReactNode;
  children: (stage: ReactNode, book: ReactNode) => ReactNode;
};

/** La salle des chaudrons : le chaudron animé à la place du décor, et le grimoire dessous. */
export function CauldronRoom({ me, refresh, cover, children }: Props) {
  const { data: bag, error: bagError, reload: reloadBag } = useApi<Bag>("/api/inventory");
  const { data: grimoire, error: bookError, reload: reloadGrimoire } = useApi<Grimoire>("/api/grimoire");
  const [talk, setTalk] = useState<DialogView | null>(null);
  const [recipe, setRecipe] = useState<{ needs: KnownRecipe["needs"] } | null>(null);
  const [busy, setBusy] = useState(false);
  const top = useRef<HTMLDivElement>(null);

  const reload = async () => {
    await Promise.all([reloadBag(), reloadGrimoire(), refresh()]);
  };
  const error = bagError || bookError;
  const owned = bag && ownedIngredients(bag);
  const stage = (
    <div ref={top}>
      <Failure text={error} />
      {talk ? (
        <Conversation place={CAULDRON_PLACE} start={talk} username={me.username} onChange={reload} onClose={() => setTalk(null)} />
      ) : cover || !owned || !grimoire ? (
        cover || <div className="cauldron-room"><p className="hint">{error ? "" : "Chargement…"}</p></div>
      ) : (
        <CauldronView owned={owned} keeper={grimoire.keeper} recipe={recipe} onBusy={setBusy} onDone={reload} onTalk={setTalk} />
      )}
    </div>
  );
  const prepare = (needs: KnownRecipe["needs"]) => {
    setRecipe({ needs });
    top.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  const blocked = busy || cover !== null || talk !== null;
  const book = grimoire && owned && (grimoire.recipes.length === 0 ? (
    <p>Votre grimoire est vide pour l'instant.</p>
  ) : (
    <Book
      grimoire={grimoire}
      owned={owned}
      action={(r) => (
        <button disabled={!hasAll(owned, r.needs) || blocked} onClick={() => prepare(r.needs)}>
          {hasAll(owned, r.needs) ? "Préparer" : "Il manque des ingrédients"}
        </button>
      )}
    />
  ));
  return children(stage, book);
}

type ViewProps = {
  owned: Record<string, number>;
  keeper: string | null;
  /** Recette dont il faut jeter les ingrédients ; un nouvel objet à chaque demande. */
  recipe: { needs: KnownRecipe["needs"] } | null;
  onBusy: (busy: boolean) => void;
  onDone: () => Promise<void>;
  onTalk: (view: DialogView) => void;
};

const PICTURED = new Set(["face", "spirit", "smiley"]);
/** Image à montrer sur la carte du résultat : la nouvelle apparence du joueur, ou le smiley gagné. */
async function pictureOf(outcome: CauldronOutcome): Promise<HTMLImageElement | null> {
  if (!outcome.success || outcome.confiscated || !PICTURED.has(outcome.result.type)) return null;
  const { type, detail } = outcome.result;
  const url = type === "smiley" ? `/smileys/${detail}.gif` : avatarUrl((await api<Me>("GET", "/api/me")).avatar, "portrait");
  return loadImage(url).catch(() => null);
}

/** Délai avant que le gardien parle, en millisecondes : l'explosion et le résultat passent d'abord. */
const REMARK_DELAY = 1250;

function CauldronView({ owned, keeper, recipe, onBusy, onDone, onTalk }: ViewProps) {
  const [remark, setRemark] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<CauldronOutcome | null>(null);
  const [error, setError] = useState("");

  const usable = Object.fromEntries(Object.entries(owned).filter(([id, n]) => n > 0 && itemInfo(id).cauldron));

  const pull = async (): Promise<void> => {
    const stage = scene.current!;
    setError("");
    setOutcome(null);
    setRemark(null);
    onBusy(true);
    const drained = stage.brew();
    try {
      const answer = await api<CauldronOutcome>("POST", "/api/cauldron", { ingredients: stage.drops });
      const picture = await pictureOf(answer).catch(() => null);
      await drained;
      stage.spend();
      setOutcome(answer);
      const { remark: said } = answer;
      const speaking = said && setTimeout(() => {
        setRemark(said.text);
        void stage.setKeeper(said.face);
      }, answer.success && answer.result.type === "keeper" ? 0 : answer.success ? REMARK_DELAY : 2 * REMARK_DELAY);
      await stage.reveal(answer, picture);
      if (answer.success && speaking) {
        // Le joueur a fini de regarder : le gardien se tait.
        clearTimeout(speaking);
        setRemark(null);
      }
      if (answer.success && answer.result.type !== "keeper") void stage.setKeeper(keeper);
      stage.finish();
      await onDone();
      if (answer.success && answer.view) onTalk(answer.view);
    } catch (e) {
      setError(messageOf(e));
      await drained;
      stage.settle();
      stage.finish();
      await onDone();
    }
    onBusy(false);
  };
  const cauldron = useCauldron("cauldron", { usable, keeper, onPull: pull, onBroken: setError });
  const { scene, state, loaded } = cauldron;
  useEffect(() => () => onBusy(false), []);
  useEffect(() => void (loaded && scene.current!.setKeeper(keeper)), [keeper, loaded]);
  useEffect(() => {
    if (loaded && recipe) scene.current!.dropAll(recipe.needs);
  }, [recipe, loaded]);
  // Le gardien reprend son air habituel dès qu'on se remet à l'ouvrage.
  useEffect(() => {
    if (!state.ready || !remark) return;
    setRemark(null);
    void scene.current!.setKeeper(keeper);
  }, [state.ready]);

  return (
    <>
      <CauldronStage cauldron={cauldron} idle={state.phase === "idle"}>{remark && <p className="keeper-says">{remark}</p>}</CauldronStage>
      <div role="status">{outcome && <OutcomeText outcome={outcome} />}</div>
      <Failure text={error} />
    </>
  );
}

/** Le dessin montre le résultat ; le texte le dit à qui ne voit pas l'écran, et précise ce que le dessin ne montre pas. */
function OutcomeText({ outcome }: { outcome: CauldronOutcome }) {
  if (!outcome.success) return <p className="sr-only">Le mélange explose. Ces ingrédients ne forment aucune recette.</p>;
  const { recipe, confiscated, result, rankUp, forQuest } = outcome;
  return (
    <>
      <p className="sr-only">{recipe}. {confiscated ? "Recette interdite : le gardien a confisqué le résultat." : result.text}</p>
      {forQuest && <p>Cette transmutation compte pour votre quête.</p>}
      {rankUp && <p>Vous montez en rang : {rankUp.rank} ({rankUp.category}).</p>}
    </>
  );
}

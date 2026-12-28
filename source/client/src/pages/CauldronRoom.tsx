import { useEffect, useRef, useState, type ReactNode } from "react";
import { CAULDRON_PLACE } from "@naturalchimie/common/landmarks.ts";
import { avatarUrl } from "@naturalchimie/common/avatarParts.ts";
import { api, messageOf, useApi } from "../core/api.ts";
import type { Bag, CauldronOutcome, DialogView, Grimoire, KnownRecipe, Me } from "../core/answers.ts";
import { Book, hasAll } from "../components/Book.tsx";
import { CauldronStage, useCauldron } from "../cauldron/Cauldron.tsx";
import { loadImage } from "../cauldron/sheet.ts";
import { t } from "../core/i18n.tsx";
import { itemInfo, ownedIngredients } from "../components/items.tsx";
import { Failure } from "../core/requests.tsx";
import { Conversation } from "../components/Talk.tsx";

type Props = {
  me: Me;
  refresh: () => Promise<void>;
  /** Conversation or map shown in place of the cauldron. */
  cover: ReactNode;
  children: (stage: ReactNode, book: ReactNode) => ReactNode;
};

/** The cauldron room: the animated cauldron in place of the scenery, and the grimoire below. */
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
        cover || <div className="cauldron-room"><p className="hint">{error ? "" : t("common.loading")}</p></div>
      ) : (
        <CauldronView owned={owned} keeper={grimoire.keeper} recipe={recipe} onPrepared={() => setRecipe(null)} onBusy={setBusy} onDone={reload} onTalk={setTalk} />
      )}
    </div>
  );
  const prepare = (needs: KnownRecipe["needs"]) => {
    setRecipe({ needs });
    top.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  const blocked = busy || cover !== null || talk !== null;
  const book = grimoire && owned && (grimoire.recipes.length === 0 ? (
    <p>{t("world.emptyGrimoire")}</p>
  ) : (
    <Book
      grimoire={grimoire}
      owned={owned}
      action={(r) => (
        <button disabled={!hasAll(owned, r.needs) || blocked} onClick={() => prepare(r.needs)}>
          {t(hasAll(owned, r.needs) ? "world.prepare" : "world.missingIngredients")}
        </button>
      )}
    />
  ));
  return children(stage, book);
}

type ViewProps = {
  owned: Record<string, number>;
  keeper: string | null;
  /** Recipe whose ingredients must be thrown in; a new object on each request. */
  recipe: { needs: KnownRecipe["needs"] } | null;
  /** They are in: the same recipe must not come back when the cauldron is shown again. */
  onPrepared: () => void;
  onBusy: (busy: boolean) => void;
  onDone: () => Promise<void>;
  onTalk: (view: DialogView) => void;
};

const PICTURED = new Set(["face", "spirit", "smiley"]);
/** Image to show on the result card: the player's new appearance, or the smiley won. */
async function pictureOf(outcome: CauldronOutcome): Promise<HTMLImageElement | null> {
  if (!outcome.success || outcome.confiscated || !PICTURED.has(outcome.result.type)) return null;
  const { type, detail } = outcome.result;
  const url = type === "smiley" ? `/smileys/${detail}.gif` : avatarUrl((await api<Me>("GET", "/api/me")).avatar, "portrait");
  return loadImage(url).catch(() => null);
}

/** Delay before the keeper speaks, in milliseconds: the explosion and the result come first. */
const REMARK_DELAY = 1250;

function CauldronView({ owned, keeper, recipe, onPrepared, onBusy, onDone, onTalk }: ViewProps) {
  const [remark, setRemark] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<CauldronOutcome | null>(null);
  const [error, setError] = useState("");
  /** Answer whose effects the page has not read yet. */
  const pending = useRef<Promise<unknown> | null>(null);

  const usable = Object.fromEntries(Object.entries(owned).filter(([id, n]) => n > 0 && itemInfo(id).cauldron));

  const pull = async (): Promise<void> => {
    const stage = scene.current!;
    setError("");
    setOutcome(null);
    setRemark(null);
    onBusy(true);
    const drained = stage.brew();
    try {
      const request = api<CauldronOutcome>("POST", "/api/cauldron", { ingredients: stage.drops });
      pending.current = request;
      const answer = await request;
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
        // The player has finished looking: the keeper falls silent.
        clearTimeout(speaking);
        setRemark(null);
      }
      if (answer.success && answer.result.type !== "keeper") void stage.setKeeper(keeper);
      stage.finish();
      pending.current = null;
      await onDone();
      if (answer.success && answer.view) onTalk(answer.view);
    } catch (e) {
      setError(messageOf(e));
      await drained;
      stage.settle();
      stage.finish();
      pending.current = null;
      await onDone();
    }
    onBusy(false);
  };
  const cauldron = useCauldron("cauldron", { usable, keeper, onPull: pull, onBroken: setError });
  const { scene, state, loaded } = cauldron;
  useEffect(() => () => {
    onBusy(false);
    // Left while it was brewing: the scene is gone, but the ingredients are spent all the same.
    void pending.current?.then(onDone, onDone);
  }, []);
  useEffect(() => void (loaded && scene.current!.setKeeper(keeper)), [keeper, loaded]);
  useEffect(() => {
    if (!loaded || !recipe) return;
    scene.current!.dropAll(recipe.needs);
    onPrepared();
  }, [recipe, loaded]);
  // The keeper resumes their usual look as soon as you get back to work.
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

/** The drawing shows the result; the text says it to those who cannot see the screen, and specifies what the drawing does not show. */
function OutcomeText({ outcome }: { outcome: CauldronOutcome }) {
  if (!outcome.success) return <p className="sr-only">{t("world.mixtureExplodes")}</p>;
  const { recipe, confiscated, result, rankUp, forQuest } = outcome;
  return (
    <>
      <p className="sr-only">{confiscated ? t("world.confiscated", { recipe }) : `${recipe}. ${result.text}`}</p>
      {forQuest && <p>{t("world.countsForQuest")}</p>}
      {rankUp && <p>{t("world.rankUp", { rank: rankUp.rank, category: rankUp.category })}</p>}
    </>
  );
}

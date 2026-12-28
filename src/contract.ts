/** What the API answers. The server builds these shapes and the browser reads them: both import them from here. */
import type { Quantities } from "./quantities.ts";
import type { School } from "./schoolNames.ts";

export type ReputationGain = { school: School; name: string; gained: number; rank: number; rankName: string; percent: number };
/** Ce qui vient de se passer, à montrer au joueur. Le texte peut mettre des mots **en gras**. */
export type Notice = {
  title?: string; text: string; rewards?: string[]; items?: Quantities;
  /** Fin d'une quête : ses gains chiffrés sont montrés à part. */
  quest?: { name: string; xp: number; gold: number; reputations: ReputationGain[] };
};

/** Une transmutation, avant que le gardien ne la commente. */
export type Brew =
  | { success: false }
  | {
      success: true;
      recipe: string;
      recipeId: string;
      category: string;
      /** Vrai si le joueur connaissait déjà la recette. */
      wasKnown: boolean;
      /** Vrai si le gardien a confisqué le résultat d'une recette interdite. */
      confiscated: boolean;
      /** `detail` nomme le smiley, la couleur ou l'effet produit. */
      result: { type: "add" | "win" | "face" | "spirit" | "smiley" | "color" | "keeper" | "kaboom"; text: string; items: Quantities; detail: string | null };
      /** Catégorie qui vient de gagner un point de rang. */
      rankPoint: string | null;
      rankUp: { category: string; rank: string } | null;
      /** Vrai si la quête suivie demandait cette transmutation. */
      forQuest: boolean;
      /** Élément rendu par un savoir de la classe. */
      saved: string | null;
    };
export type KeeperRemark = { text: string; face: string | null };

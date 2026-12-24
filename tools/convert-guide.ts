/** Convertit l'aide du jeu (help.xml) et les titres (goals.xml). */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const attribute = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
const elements = (source: string, name: string) => [...source.matchAll(new RegExp(`<${name}\\b([^>]*)>([\\s\\S]*?)</${name}>`, "g"))].map(([, head, body]) => ({ head, body }));
const read = (source: string, file: string) => readFileSync(join(source, file), "utf8").replace(/<!--[\s\S]*?-->/g, "");

/** Titres qui demandent une fonction absente du remake : version d'essai, salon de 2010 et manifestation. */
const LOST_TITLES = ["tbeta", "fjv", "amanif"];

export const convertTitles = (source: string) =>
  elements(read(source, "goals.xml"), "goal").flatMap(({ head, body }) => {
    const titles = [...body.matchAll(/<title\b[^>]*>/g)].map(([tag]) => ({ at: Number(attribute(tag, "k")), name: attribute(tag, "name").trim() }));
    const id = attribute(head, "id");
    return titles.length && !LOST_TITLES.includes(id) ? [{ id, name: attribute(head, "name"), titles }] : [];
  });

/** Pages de l'aide d'origine et leur équivalent ici. Les autres liens deviennent du texte. */
const PAGES: Record<string, string> = { "/act/bag": "/inventaire", "/sct": "/classes" };
const SECTION_FIXES: Record<string, string> = { zone: "zones", caul: "cauldron", exp: "level" };

/** Passages sur la banque ou le support, qui n'existent pas ici : « section:titre ». */
const DROPPED = new Set(["bank:Obtenir des pyrams", "faq:La Foire aux Questions"]);
const DROPPED_SECTIONS = new Set(["support"]);
/** Phrases d'origine qui ne décrivent plus ce remake, et ce qui les remplace. */
const FIXES: [string, string][] = [
  ["les touches nécessaires sont indiquées en jeu. Ouf !", "les touches nécessaires sont indiquées en jeu. Ouf !\n\nSur téléphone, des boutons remplacent les touches."],
  ["Un alchimiste peut être de niveau 15 au maximum.", "Un alchimiste peut être de niveau 19 au maximum."],
  ["cliquez sur le bouton **Se déplacer**.", "cliquez sur **Monde**."],
  ["représentée par le **globe bleu** sous votre personnage. Remplissez le globe", "représentée par la barre sous votre nom. Remplissez-la"],
  ["Passez votre souris dessus pour voir ce que vous devez faire.", "Cliquez dessus pour voir ce que vous devez faire."],
  [" Vous pouvez désactiver cette option dans vos préférences si vous trouvez cela trop facile.", ""],
  ["\nSi vous avez beaucoup de bazar, utilisez **les flèches droite et gauche ou les touches fléchées du clavier** pour faire défiler votre inventaire.", ""],
  ["\n\nPour tout savoir, vous pouvez consulter le Guide pour monter sa réputation efficacement.", ""],
  ["Chaque jour, vous disposez d'**un pyram gratuit** pour jouer une partie.", "Chaque jour, vous retrouvez **des pyrams gratuits**. Un pyram permet de jouer une partie."],
  ["pour la somme de 400.", "pour la somme de 400 kubors."],
  ["Cette action coûte 1500.", "Cette action coûte 1500 kubors."],
  ["Il exites 5 factions", "Il existe 5 factions"],
  ["Les ojectifs demandés", "Les objectifs demandés"],
  ["Pour gagner de l'expérience, il faut aussi appartenir à une [école d'alchimie](/aide/school). Indispensable pour pouvoir progresser !", "On gagne de l'expérience même sans appartenir à une [école d'alchimie](/aide/school)."],
  ["Il faut absolument **choisir une école** pour gagner de l'expérience.", "Vous pouvez en **choisir une** pour profiter de ses avantages."],
  ["En plus de permettre de gagner de l'expérience, votre école vous offre", "Votre école vous offre"],
  ["arbre des avoirs", "arbre des savoirs"],
];

export function convertHelp(source: string) {
  const xml = read(source, "help.xml");
  const sections = new Set(elements(xml, "h").map((s) => attribute(s.head, "id")).filter((id) => !DROPPED_SECTIONS.has(id)));
  const link = (href: string, text: string) => {
    const asked = /^\/help\?id=(\w+)$/.exec(href)?.[1];
    const section = asked && (SECTION_FIXES[asked] ?? asked);
    if (section && !sections.has(section)) throw new Error(`page d'aide inconnue : ${asked}`);
    const page = section ? `/aide/${section}` : PAGES[href];
    return page ? `[${text}](${page})` : text;
  };
  const used = new Set<string>();
  /** Garde les paragraphes, les listes, le gras et les liens, dans une écriture que la page sait lire. */
  const rich = (html: string) => {
    let text = html
      .replace(/\s+/g, " ")
      .replace(/<a href="([^"]*)">([\s\S]*?)<\/a>/g, (_, href, inner) => link(href, inner.replace(/<[^>]*>/g, "")))
      .replace(/<\/?(strong|em)>/g, "**")
      .replace(/<br ?\/?>/g, "\n")
      .replace(/\s*<li[^>]*>\s*/g, "\n- ")
      .replace(/\s*<\/ul>\s*/g, "\n\n")
      .replace(/<[^>]*>/g, "")
      .replace(/ +(?=[.,]| )/g, "")
      .replace(/[ \t]*\n[ \t]*/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    for (const [from, to] of FIXES) {
      if (!text.includes(from)) continue;
      used.add(from);
      text = text.replace(from, to).trim();
    }
    return text;
  };
  /** Certaines illustrations citées par l'archive n'ont pas été retrouvées. */
  const illustration = (head: string) => {
    const image = `/help/${attribute(head, "img").toLowerCase()}`;
    return existsSync(join(import.meta.dirname, "../public", image)) ? image : undefined;
  };
  const help = elements(xml, "h").flatMap(({ head, body }) => {
    const id = attribute(head, "id");
    if (!sections.has(id)) return [];
    const blocks = elements(body, "b").flatMap((b) => {
      const title = attribute(b.head, "title").trim();
      const text = (part: string) => elements(b.body, "t").filter((t) => attribute(t.head, "id") === part).map((t) => rich(t.body)).join("\n\n");
      return DROPPED.has(`${id}:${title}`) ? [] : [{ title, image: illustration(b.head), text: text("desc"), tip: text("tip") || undefined }];
    });
    return [{ id, title: attribute(head, "title"), blocks }];
  });
  const missed = FIXES.filter(([from]) => !used.has(from));
  if (missed.length) throw new Error(`passages introuvables dans l'aide :\n${missed.map(([from]) => from).join("\n")}`);
  const menu = elements(xml, "box").map(({ head, body }) => ({
    title: attribute(head, "title"),
    pages: elements(body, "t").map((t) => attribute(t.head, "to")).filter((id) => sections.has(id)),
  }));
  return { menu, sections: help };
}

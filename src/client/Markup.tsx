import type { ReactNode } from "react";
import { Link } from "./router.tsx";

/** Gras et liens d'une ligne : « **gras** » et « [texte](/adresse) ». Un lien peut être en gras. */
const inline = (text: string): ReactNode[] =>
  text.split(/(\*\*.+?\*\*|\[[^\]]+\]\([^)]+\))/).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith("**")) return <strong key={i}>{inline(part.slice(2, -2))}</strong>;
    const [, label, href] = /^\[(.+)\]\((.+)\)$/.exec(part)!;
    return <Link key={i} href={href}>{label}</Link>;
  });

export const Inline = ({ text }: { text: string }) => <>{inline(text)}</>;

/** Texte de l'aide : paragraphes, retours à la ligne et listes à tirets. */
export function Markup({ text }: { text: string }) {
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const paragraph of text.split(/\n{2,}/)) {
    let current: { list: boolean; lines: string[] } | undefined;
    for (const line of paragraph.split("\n")) {
      const list = line.startsWith("- ");
      if (current?.list !== list) blocks.push((current = { list, lines: [] }));
      current.lines.push(list ? line.slice(2) : line);
    }
  }
  return blocks.map(({ list, lines }, i) =>
    list ? (
      <ul key={i}>{lines.map((line, j) => <li key={j}><Inline text={line} /></li>)}</ul>
    ) : (
      <p key={i} className="presentation"><Inline text={lines.join("\n")} /></p>
    ),
  );
}

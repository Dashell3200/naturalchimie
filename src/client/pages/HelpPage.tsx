import help from "../../data/help.json" with { type: "json" };
import { Markup } from "../Markup.tsx";
import { Link } from "../router.tsx";

const sections = new Map(help.sections.map((s) => [s.id, s]));

/** L'aide d'origine, corrigée là où ce remake suit d'autres règles. */
export function HelpPage({ id }: { id: string }) {
  const section = sections.get(id);
  return (
    <section className="page wide help">
      <h1>Aide</h1>
      <nav aria-label="Pages de l'aide">
        {help.menu.map(({ title, pages }) => (
          <div key={title}>
            <h2>{title}</h2>
            <ul>{pages.map((page) => <li key={page}><Link href={`/aide/${page}`} aria-current={page === id ? "page" : undefined}>{sections.get(page)!.title}</Link></li>)}</ul>
          </div>
        ))}
      </nav>
      {section ? (
        <article>
          <h2>{section.title}</h2>
          {section.blocks.map((block, i) => (
            <section key={i}>
              {block.title && <h3>{block.title}</h3>}
              <Markup text={block.text} />
              {"tip" in block && block.tip && <div className="notice"><Markup text={block.tip} /></div>}
            </section>
          ))}
        </article>
      ) : (
        <p role="alert">Cette page d'aide n'existe pas.</p>
      )}
    </section>
  );
}

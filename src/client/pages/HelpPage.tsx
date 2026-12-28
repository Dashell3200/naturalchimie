import help from "../../data/help.json" with { type: "json" };
import { Markup } from "../Markup.tsx";
import { Link } from "../router.tsx";

const sections = new Map(help.sections.map((s) => [s.id, s]));
const order = help.menu.flatMap((m) => m.pages);

/** The original help, with its illustrations, corrected where this remake follows other rules. */
export function HelpPage({ id }: { id: string }) {
  const section = sections.get(id);
  const next = sections.get(order[order.indexOf(id) + 1] ?? "");
  return (
    <section className="help">
      {section ? (
        <article>
          <h1><span className="sr-only">{section.title} : </span>Aide</h1>
          {section.blocks.map((block) => (
            <section key={block.title}>
              <h2>{block.title}</h2>
              <div className="chapter">
                {"image" in block && <img src={block.image} alt="" />}
                <div><Markup text={block.text} /></div>
              </div>
              {"tip" in block && block.tip && <div className="panel"><Markup text={block.tip} /></div>}
            </section>
          ))}
          {next && <Link href={`/aide/${next.id}`} className="plank-next">{next.title}</Link>}
          <img className="help-shelf" src="/help/shelf.jpg" alt="" />
        </article>
      ) : (
        <article><h1>Aide</h1><p role="alert">Cette page d'aide n'existe pas.</p></article>
      )}
      <nav aria-label="Pages de l'aide">
        {help.menu.map(({ title, pages }) => (
          <div key={title}>
            <h2>{title}</h2>
            <ul>{pages.map((page) => <li key={page}><Link href={`/aide/${page}`} aria-current={page === id ? "page" : undefined}>{sections.get(page)!.title}</Link></li>)}</ul>
          </div>
        ))}
      </nav>
    </section>
  );
}

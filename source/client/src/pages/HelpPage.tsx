import help from "../../data/help.json" with { type: "json" };
import { t, T, textOf } from "../core/i18n.tsx";
import { Markup } from "../components/Markup.tsx";
import { Link } from "../core/router.tsx";

const say = (key: string) => textOf(`help.${key}`)!;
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
          <h1><T id="account.helpHeading" values={{ title: say(`${id}.title`), sr: (inside) => <span className="sr-only">{inside}</span> }} /></h1>
          {section.blocks.map((block, i) => (
            <section key={i}>
              <h2>{say(`${id}.${i}.title`)}</h2>
              <div className="chapter">
                {"image" in block && <img src={block.image} alt="" />}
                <div><Markup text={say(`${id}.${i}.text`)} /></div>
              </div>
              {"tip" in block && block.tip && <div className="panel"><Markup text={say(`${id}.${i}.tip`)} /></div>}
            </section>
          ))}
          {next && <Link href={`/aide/${next.id}`} className="plank-next">{say(`${next.id}.title`)}</Link>}
          <img className="help-shelf" src="/help/shelf.jpg" alt="" />
        </article>
      ) : (
        <article><h1>{t("common.help")}</h1><p role="alert">{t("account.helpMissing")}</p></article>
      )}
      <nav aria-label={t("account.helpPages")}>
        {help.menu.map(({ pages }, i) => (
          <div key={i}>
            <h2>{say(`menu.${i}`)}</h2>
            <ul>{pages.map((page) => <li key={page}><Link href={`/aide/${page}`} aria-current={page === id ? "page" : undefined}>{say(`${page}.title`)}</Link></li>)}</ul>
          </div>
        ))}
      </nav>
    </section>
  );
}

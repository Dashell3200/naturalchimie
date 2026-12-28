/** A post of the forum of Eternaltwin. Its HTML comes from outside: it is read without ever entering the page, and only known marks are drawn again. */
import type { ReactNode } from "react";

const TAGS = ["strong", "em", "u", "ul", "ol", "li", "blockquote", "p", "pre", "code", "span", "div"] as const;
type Tag = (typeof TAGS)[number];
/** Marks named by a class, drawn in style.css. */
const MARK = /^(?:strikethrough|underline|mkt-[a-z-]+)$/;
const ICON = /^mkt-icon-(.+)$/;

const draw = (nodes: NodeListOf<ChildNode>): ReactNode[] => [...nodes].map((node, key) => drawNode(node, key));

function drawNode(node: ChildNode, key: number): ReactNode {
  if (!(node instanceof Element)) return node.nodeType === Node.TEXT_NODE ? node.textContent : null;
  const name = node.localName;
  if (name === "script" || name === "style") return null;
  if (name === "br") return <br key={key} />;
  const classes = [...node.classList].filter((c) => MARK.test(c));
  const icon = classes.map((c) => ICON.exec(c)?.[1]).find(Boolean);
  if (icon) return `:${icon}:`;
  // « collapse » is a title, then what it hides.
  if (classes.includes("mkt-collapsor")) return null;
  if (classes.includes("mkt-collapsed")) return <details key={key}><summary>{node.previousElementSibling?.textContent}</summary>{draw(node.childNodes)}</details>;
  if (name === "a") {
    const href = node.getAttribute("href") ?? "";
    return /^https?:\/\//.test(href) ? <a key={key} href={href} target="_blank" rel="noopener nofollow ugc">{draw(node.childNodes)}</a> : draw(node.childNodes);
  }
  if (!TAGS.includes(name as Tag)) return draw(node.childNodes);
  const Mark = name as Tag;
  return <Mark key={key} className={classes.join(" ") || undefined}>{draw(node.childNodes)}</Mark>;
}

export const CommunityText = ({ html }: { html: string }) => <div className="shared-post">{draw(new DOMParser().parseFromString(html, "text/html").body.childNodes)}</div>;

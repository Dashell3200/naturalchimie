import { byOrder, formatNumber, ItemIcon, plural } from "./items.tsx";

/** Chiffres dessinés du jeu d'origine : hauteur, largeur et position dans user_digits.webp. */
const DIGITS = { gold: [8, 14, 0], token: [7, 14, 14], xp: [6, 11, 28], moves: [6, 11, 39], grade: [10, 18, 50] };

export const Digits = ({ kind, value }: { kind: keyof typeof DIGITS; value: number }) => {
  const [width, height, y] = DIGITS[kind];
  return (
    <span className={`digits ${kind}`} style={{ height }}>
      {[...String(value)].map((digit, i) => <i key={i} style={{ width, backgroundPosition: `${-width * Number(digit)}px ${-y}px` }} />)}
    </span>
  );
};

/** Prix en chiffres d'origine, avec les pyrams puis les kubors. */
export const Price = ({ tokens, gold }: { tokens: number; gold: number }) => (
  <span className="price">
    <span className="sr-only">{[tokens && plural(tokens, "pyram"), gold && plural(gold, "kubor")].filter(Boolean).join(" et ") || "Gratuit"}</span>
    <span aria-hidden="true">
      {tokens > 0 && <><Digits kind="token" value={tokens} /><img src="/skin/pyram.gif" alt="" /></>}
      {gold > 0 && <><Digits kind="gold" value={gold} /><img src="/skin/kubor.gif" alt="" /></>}
      {tokens + gold === 0 && "Gratuit"}
    </span>
  </span>
);

const FONTS = {
  xp: ["/skin/xp.gif", "points d'expérience"],
  kubor: ["/skin/kubor.gif", "kubors"],
};
/** Gain en petits chiffres d'origine, suivi de son icône. */
export const Won = ({ kind, value }: { kind: keyof typeof FONTS; value: number }) => (
  <span className="won">
    <span className="sr-only">{formatNumber(value)} {FONTS[kind][1]}</span>
    <span aria-hidden="true">{[...String(value)].map((c, i) => <img key={i} src={`/font/${kind}/${c}.png`} alt="" />)} <img src={FONTS[kind][0]} alt="" /></span>
  </span>
);
/** Éléments ou objets gagnés, avec leur quantité posée dans le coin. */
export const WonItems = ({ items }: { items: Record<string, number> }) => (
  <ul className="won-items">
    {Object.entries(items).sort(([a], [b]) => byOrder(a, b)).map(([id, n]) => (
      <li key={id}><ItemIcon id={id} /><span className="sr-only">{n}</span><span aria-hidden="true">{[...String(n)].map((c, i) => <img key={i} src={`/font/element/${c}.png`} alt="" />)}</span></li>
    ))}
  </ul>
);

/** Score en chiffres d'origine, comme « 1.302.194Pts ». */
export const ScoreDigits = ({ value }: { value: number }) => (
  <span className="score-digits">
    <span className="sr-only">{formatNumber(value)} points</span>
    <span aria-hidden="true">{[...formatNumber(value)].map((c, i) => <img key={i} src={`/skin/score/${/\d/.test(c) ? c : "dot"}.gif`} alt="" />)}<img src="/skin/score/pts.gif" alt="" /></span>
  </span>
);

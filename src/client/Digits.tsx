import { formatNumber, plural } from "./items.tsx";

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

/** Score en chiffres d'origine, comme « 1.302.194Pts ». */
export const ScoreDigits = ({ value }: { value: number }) => (
  <span className="score-digits">
    <span className="sr-only">{formatNumber(value)} points</span>
    <span aria-hidden="true">{[...formatNumber(value)].map((c, i) => <img key={i} src={`/skin/score/${/\d/.test(c) ? c : "dot"}.gif`} alt="" />)}<img src="/skin/score/pts.gif" alt="" /></span>
  </span>
);

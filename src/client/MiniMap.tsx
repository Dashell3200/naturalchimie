import shapes from "../data/mapShapes.json" with { type: "json" };

/** L'image du monde est un quart plus grande que ses coordonnées. */
const SCALE = 1.25;
const [WIDTH, HEIGHT] = [100, 80];
const [IMAGE_WIDTH, IMAGE_HEIGHT] = [1875, 1125];

/** Morceau de carte centré sur un lieu, entouré de lumière. */
export function MiniMap({ place, position }: { place: string; position: [number, number] }) {
  const [x, y] = position.map((n) => n * SCALE);
  const outline = (shapes.places as Record<string, string>)[place];
  return (
    <svg className="mini-map" viewBox={`${x - WIDTH / 2} ${y - 50} ${WIDTH} ${HEIGHT}`} width={WIDTH} height={HEIGHT} aria-hidden="true">
      <image href="/skin/map.jpg" width={IMAGE_WIDTH} height={IMAGE_HEIGHT} />
      {outline && <path d={outline} transform={`translate(${x} ${y}) scale(${SCALE})`} />}
    </svg>
  );
}

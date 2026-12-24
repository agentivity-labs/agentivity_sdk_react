/**
 * The picture an agent, a team or a workflow gets when it has neither a portrait nor an icon: a 5×5 mirrored pattern drawn from
 * its id, in one of eight colours — the same id gives the same picture in the Studio, the Desk and every app (the Flutter SDK
 * draws it the same way, `AgUiPixelPicture`).
 */

/** The eight colours a picture is drawn in. */
export const PIXEL_PALETTE = ['#7C5CFA', '#5468F0', '#2FB98A', '#1FA2B5', '#E0567E', '#E09A2B', '#3B9BEA', '#B357D6'] as const;

/** What a picture is drawn with: its 25 cells (row by row, mirrored) and its colour. */
export function pixelDrawing(seed: string): { cells: boolean[]; color: string } {
  // FNV-1a over the UTF-8 of the seed, as the Flutter SDK does.
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(seed)) {
    hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  }
  const cells = new Array<boolean>(25).fill(false);
  for (let row = 0; row < 5; row++) {
    for (let column = 0; column < 3; column++) {
      const on = ((hash >>> (row * 3 + column)) & 1) === 1;
      cells[row * 5 + column] = on;
      cells[row * 5 + (4 - column)] = on;
    }
  }
  if (!cells.includes(true)) cells[12] = true;
  return { cells, color: PIXEL_PALETTE[(hash >>> 16) % PIXEL_PALETTE.length]! };
}

/** The cells of a picture as SVG rectangles in a `size` box at (x, y) — to draw it inside an `<svg>` (a graph). */
export function PixelCells({ seed, size, x = 0, y = 0 }: { seed: string; size: number; x?: number; y?: number }) {
  const { cells, color } = pixelDrawing(seed);
  const cell = size / 5;
  return (
    <g fill={color} aria-hidden="true">
      {cells.map((on, i) => (on ? <rect key={i} x={x + (i % 5) * cell} y={y + Math.floor(i / 5) * cell} width={cell + 0.4} height={cell + 0.4} /> : null))}
    </g>
  );
}

/** The picture on its own: the pattern on a faint ground of its colour, round or with rounded corners. */
export function PixelPicture({ seed, size = 32, shape = 'rounded', className }: { seed: string; size?: number; shape?: 'rounded' | 'circle' | 'bare'; className?: string }) {
  const { color } = pixelDrawing(seed);
  const padding = shape === 'bare' ? 0 : size * 0.18;
  const radius = shape === 'circle' ? size / 2 : size * 0.28;
  return (
    <svg className={className} width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-hidden="true">
      {shape !== 'bare' && <rect width={size} height={size} rx={radius} ry={radius} fill={color} fillOpacity={0.16} />}
      <PixelCells seed={seed} size={size - padding * 2} x={padding} y={padding} />
    </svg>
  );
}

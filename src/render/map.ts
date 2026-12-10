// Crew's own city map, drawn as plain SVG and used as the backdrop behind every card.
// It's procedural and seeded by the ticket key, so each ticket gets its own neighbourhood
// and the same ticket always looks the same. No game maps, just rectangles and curves.

import { theme } from "./theme.js";

/** Small, fast, seedable random numbers (mulberry32). */
function rng(seed: string): () => number {
  let h = 1779033703;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 3432918353) >>> 0;
  let a = h || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const map = {
  road: "#fffaf1",
  block: "#f3e8d4",
  park: "#bfdca3",
  parkDark: "#a6cb8a",
  plaza: "#f6d9cf",
  sand: "#f7dca2",
  water: "#62c2c8",
  waterDeep: "#4aaebd",
  wave: "#86d3d6",
  highway: "#f6c66b",
  highwayEdge: "#e3a748",
  buildings: ["#f2bccb", "#f6d08f", "#a9d8dc", "#e9dcc6", "#f4c6a8"],
  shade: "rgba(90, 60, 30, 0.16)",
};

const f1 = (n: number) => Math.round(n * 10) / 10;

/** The map as SVG elements (no outer <svg>), filling `width` x `height`. */
export function mapLayer(seed: string, width: number, height: number): string {
  const rand = rng(seed || "crew");
  const out: string[] = [];
  const between = (lo: number, hi: number) => lo + rand() * (hi - lo);

  // Streets: the background shows through the gaps between blocks.
  out.push(`<rect width="${width}" height="${height}" fill="${map.road}"/>`);

  // City blocks on a grid tilted like a real street plan.
  const angle = f1(between(-24, -12));
  const cell = between(52, 64);
  const gap = 7;
  // Only the cells that can land on the canvas once rotated: a square around the centre
  // as wide as the canvas diagonal.
  const cx = width / 2;
  const cy = height / 2;
  const reach = Math.hypot(width, height) / 2 + cell;
  out.push(`<g transform="rotate(${angle} ${cx} ${cy})">`);
  for (let gx = cx - reach; gx < cx + reach; gx += cell) {
    for (let gy = cy - reach; gy < cy + reach; gy += cell * 0.8) {
      const x = f1(gx + gap / 2);
      const y = f1(gy + gap / 2);
      const w = f1(cell - gap);
      const h = f1(cell * 0.8 - gap);
      const roll = rand();
      if (roll < 0.12) {
        out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${map.park}"/>`);
        out.push(`<circle cx="${f1(x + w * 0.3)}" cy="${f1(y + h * 0.4)}" r="4" fill="${map.parkDark}"/>`);
        out.push(`<circle cx="${f1(x + w * 0.65)}" cy="${f1(y + h * 0.6)}" r="5" fill="${map.parkDark}"/>`);
        continue;
      }
      out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${roll < 0.2 ? map.plaza : map.block}"/>`);
      // A few buildings per block, each with a soft shadow for a hint of depth.
      const count = 1 + Math.floor(rand() * 3);
      for (let i = 0; i < count; i++) {
        const bw = f1(between(10, w * 0.45));
        const bh = f1(between(9, h * 0.5));
        const bx = f1(x + between(3, w - bw - 3));
        const by = f1(y + between(3, h - bh - 3));
        const color = map.buildings[Math.floor(rand() * map.buildings.length)];
        out.push(`<rect x="${f1(bx + 2.5)}" y="${f1(by + 2.5)}" width="${bw}" height="${bh}" rx="1.5" fill="${map.shade}"/>`);
        out.push(`<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="1.5" fill="${color}"/>`);
      }
    }
  }
  out.push(`</g>`);

  // One sweeping highway across town.
  const hy = between(0.2, 0.75) * height;
  const highway = `M -20 ${f1(hy)} C ${f1(width * 0.3)} ${f1(hy - between(40, 90))}, ${f1(width * 0.6)} ${f1(hy + between(40, 90))}, ${width + 20} ${f1(hy - between(-30, 30))}`;
  out.push(`<path d="${highway}" fill="none" stroke="${map.highwayEdge}" stroke-width="13" stroke-linecap="round"/>`);
  out.push(`<path d="${highway}" fill="none" stroke="${map.highway}" stroke-width="9" stroke-linecap="round"/>`);

  // Coastline along the right side: sand, then shallow and deep water.
  const top = width * between(0.7, 0.8);
  const bottom = width * between(0.78, 0.9);
  const coast = (dx: number) =>
    `M ${f1(top + dx)} -10 C ${f1(top + dx - between(20, 60))} ${f1(height * 0.35)}, ${f1(bottom + dx + between(10, 50))} ${f1(height * 0.65)}, ${f1(bottom + dx)} ${height + 10} L ${width + 10} ${height + 10} L ${width + 10} -10 Z`;
  out.push(`<path d="${coast(-12)}" fill="${map.sand}"/>`);
  out.push(`<path d="${coast(0)}" fill="${map.water}"/>`);
  out.push(`<path d="${coast(46)}" fill="${map.waterDeep}"/>`);
  for (let i = 0; i < 6; i++) {
    const wx = f1(between(bottom + 10, width - 10));
    const wy = f1(between(10, height - 10));
    out.push(`<path d="M ${wx} ${wy} q 4 -3 8 0 t 8 0" fill="none" stroke="${map.wave}" stroke-width="1.6" stroke-linecap="round"/>`);
  }

  return out.join("");
}

/** A coral map pin with a heart, its tip at (x, y): where the job is. */
export function waypoint(x: number, y: number): string {
  const heart =
    "M12 21C12 21 3 15 3 8.8C3 5.6 5.5 3.5 8.2 3.5C10 3.5 11.3 4.5 12 5.8C12.7 4.5 14 3.5 15.8 3.5C18.5 3.5 21 5.6 21 8.8C21 15 12 21 12 21Z";
  return [
    `<g transform="translate(${x} ${y})">`,
    `<ellipse cx="0" cy="2" rx="9" ry="3" fill="rgba(60, 30, 10, 0.25)"/>`,
    `<path d="M0 0 C -4 -8 -14 -14 -14 -24 A 14 14 0 1 1 14 -24 C 14 -14 4 -8 0 0 Z" fill="${theme.stripe[0]}" stroke="#ffffff" stroke-width="2.5"/>`,
    `<g transform="translate(-7.5 -32) scale(0.62)"><path d="${heart}" fill="#ffffff"/></g>`,
    `</g>`,
  ].join("");
}

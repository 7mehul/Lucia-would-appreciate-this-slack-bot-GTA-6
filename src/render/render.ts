import { Resvg } from "@resvg/resvg-js";
import gifenc from "gifenc";
import satori from "satori";
import { DONE_FRAMES, DONE_FRAME_MS, doneFrame, jobCard } from "./card.js";
import { fonts } from "./fonts.js";
import type { El } from "./h.js";
import { legible } from "./legible.js";
import { mapLayer, waypoint } from "./map.js";
import type { DoneCard, JobCard } from "./model.js";
import { CANVAS_HEIGHT, CANVAS_WIDTH, CARD_HEIGHT, CARD_WIDTH, PANEL_X, PANEL_Y, SCALE } from "./theme.js";

/**
 * Drawing is heavy work, so pictures take turns: however many tickets are finished at once, Crew
 * needs the memory for one. In between, it lets go of the CPU so clicks in Slack get answered
 * (Slack only waits 3 seconds), and so the memory of what's been drawn can be freed.
 */
let lastInLine: Promise<unknown> = Promise.resolve();

function inTurn<T>(draw: () => Promise<T>): Promise<T> {
  const p = lastInLine.then(breathe).then(draw);
  lastInLine = p.catch(() => undefined);
  return p;
}

const breathe = () => new Promise<void>((resolve) => setImmediate(resolve));

/** The card panel on its own, laid out by Satori. */
async function panelSvg(el: El): Promise<string> {
  return satori(el as never, { width: CARD_WIDTH, height: CARD_HEIGHT, fonts: fonts() });
}

/** Each ticket gets its own neighbourhood: the map is seeded by the ticket key. */
function backdrop(m: JobCard): string {
  const seed = m.meta.split(" · ")[0] || m.objective;
  return mapLayer(seed, CANVAS_WIDTH, CANVAS_HEIGHT);
}

const svgOpen = `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}" viewBox="0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}">`;

/** What stays still: the map and the panel's soft shadow. */
function backLayer(map: string): string {
  return (
    map +
    `<defs><filter id="crew-shadow" x="-10%" y="-20%" width="120%" height="150%"><feGaussianBlur stdDeviation="9"/></filter></defs>` +
    `<rect x="${PANEL_X}" y="${PANEL_Y + 8}" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="rgba(45, 25, 5, 0.45)" filter="url(#crew-shadow)"/>`
  );
}

/** What changes: the panel, with the waypoint pin on top. */
function frontLayer(panel: string): string {
  return panel.replace("<svg ", `<svg x="${PANEL_X}" y="${PANEL_Y}" `) + waypoint(CANVAS_WIDTH - 66, PANEL_Y + 6);
}

function compose(map: string, panel: string): string {
  return `${svgOpen}${backLayer(map)}${frontLayer(panel)}</svg>`;
}

function rasterize(svg: string, scale: number) {
  // Satori has already turned the text into shapes. Looking through the computer's fonts for every
  // picture would be the slowest part of drawing it.
  return new Resvg(svg, { fitTo: { mode: "zoom", value: scale }, font: { loadSystemFonts: false } }).render();
}

export function renderJobCardPng(job: JobCard, scale = SCALE): Promise<Buffer> {
  return inTurn(async () => {
    const m = await legible(job);
    return rasterize(compose(backdrop(m), await panelSvg(jobCard(m))), scale).asPng();
  });
}

/** The final, resting frame of the completion animation as a PNG. */
export async function renderDoneCardPng(m: DoneCard): Promise<Buffer> {
  return renderDoneFramePng(m, DONE_FRAMES - 1);
}

/** One frame of the completion animation as a PNG (for previews and debugging). */
export function renderDoneFramePng(done: DoneCard, f: number): Promise<Buffer> {
  return inTurn(async () => {
    const m = await legible(done);
    return rasterize(compose(backdrop(m), await panelSvg(doneFrame(m, f))), SCALE).asPng();
  });
}

/**
 * The +♥ completion animation. In Slack it plays once and stays on the final frame.
 * With `loop` (for the README and demos) it starts on the job card, plays, holds, and repeats.
 *
 * The map never moves, so after the first frame each frame only stores the pixels that
 * changed (the rest are transparent and show the previous frame). One shared palette keeps
 * colours stable between frames. That keeps the GIF about as small as it was without the map.
 */
export function renderDoneGif(done: DoneCard, opts: { scale?: number; loop?: boolean } = {}): Promise<Buffer> {
  return inTurn(async () => drawDoneGif(await legible(done), opts));
}

async function drawDoneGif(m: DoneCard, opts: { scale?: number; loop?: boolean }): Promise<Buffer> {
  const { GIFEncoder, quantize, applyPalette } = gifenc;
  const scale = opts.scale ?? SCALE;
  const steps: Array<{ panel: El; delay: number }> = [];
  if (opts.loop) steps.push({ panel: jobCard(m), delay: 1400 });
  for (let f = 0; f < DONE_FRAMES; f++) {
    const last = f === DONE_FRAMES - 1;
    steps.push({ panel: doneFrame(m, f), delay: opts.loop && last ? 2600 : DONE_FRAME_MS });
  }

  // Draw the map once, then lay each frame's panel over it. resvg's pixels are premultiplied,
  // so "over" is just front + back * (1 - front alpha).
  const back = rasterize(`${svgOpen}${backLayer(backdrop(m))}</svg>`, scale);
  const { width, height } = back;
  const backPx = back.pixels;
  const draw = async (f: number): Promise<Uint8Array> => {
    await breathe();
    const front = rasterize(`${svgOpen}${frontLayer(await panelSvg(steps[f]!.panel))}</svg>`, scale).pixels;
    const out = new Uint8Array(backPx.length);
    for (let i = 0; i < out.length; i += 4) {
      const keep = 255 - front[i + 3]!;
      out[i] = front[i]! + ((backPx[i]! * keep + 127) / 255) | 0;
      out[i + 1] = front[i + 1]! + ((backPx[i + 1]! * keep + 127) / 255) | 0;
      out[i + 2] = front[i + 2]! + ((backPx[i + 2]! * keep + 127) / 255) | 0;
      out[i + 3] = 255;
    }
    return out;
  };

  // Build the palette from a few frames that between them hold every colour, and keep the
  // last slot free to mean "transparent". Only those few are kept; the rest are drawn as they're needed.
  const n = steps.length;
  const picks = [0, Math.floor(n / 3), Math.floor(n / 2), n - 1];
  const drawn = new Map<number, Uint8Array>();
  for (const f of picks) drawn.set(f, await draw(f));
  const sample = new Uint8Array(picks.length * backPx.length);
  picks.forEach((f, i) => sample.set(drawn.get(f)!, i * backPx.length));
  await breathe();
  const palette = quantize(sample, 255);
  const transparentIndex = palette.length;
  palette.push([255, 0, 255]);

  const encoder = GIFEncoder();
  let previous: Uint8Array | undefined;
  for (let i = 0; i < n; i++) {
    const { delay } = steps[i]!;
    const index = applyPalette(drawn.get(i) ?? (await draw(i)), palette);
    drawn.delete(i);
    if (!previous) {
      encoder.writeFrame(index, width, height, { palette, delay, repeat: opts.loop ? 0 : -1 });
    } else {
      const delta = index.slice();
      for (let p = 0; p < delta.length; p++) if (delta[p] === previous[p]) delta[p] = transparentIndex;
      // dispose 1 = keep the previous frame underneath.
      encoder.writeFrame(delta, width, height, { delay, transparent: true, transparentIndex, dispose: 1 });
    }
    previous = index;
  }
  encoder.finish();
  return Buffer.from(encoder.bytes());
}

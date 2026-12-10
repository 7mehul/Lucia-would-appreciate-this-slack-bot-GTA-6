import { Resvg } from "@resvg/resvg-js";
import gifenc from "gifenc";
import satori from "satori";
import { DONE_FRAMES, DONE_FRAME_MS, doneFrame, jobCard } from "./card.js";
import { fonts } from "./fonts.js";
import type { El } from "./h.js";
import type { DoneCard, JobCard } from "./model.js";
import { CARD_HEIGHT, CARD_WIDTH, SCALE } from "./theme.js";

async function toSvg(el: El): Promise<string> {
  return satori(el as never, { width: CARD_WIDTH, height: CARD_HEIGHT, fonts: fonts() });
}

function rasterize(svg: string, scale: number) {
  return new Resvg(svg, { fitTo: { mode: "zoom", value: scale } }).render();
}

export async function renderJobCardPng(m: JobCard): Promise<Buffer> {
  return rasterize(await toSvg(jobCard(m)), SCALE).asPng();
}

/** The final, resting frame of the completion animation as a PNG. */
export async function renderDoneCardPng(m: DoneCard): Promise<Buffer> {
  return rasterize(await toSvg(doneFrame(m, DONE_FRAMES - 1)), SCALE).asPng();
}

/** One frame of the completion animation as a PNG (for previews and debugging). */
export async function renderDoneFramePng(m: DoneCard, f: number): Promise<Buffer> {
  return rasterize(await toSvg(doneFrame(m, f)), SCALE).asPng();
}

/** The +♥ completion animation. Plays once and stays on the final frame. */
export async function renderDoneGif(m: DoneCard, scale = SCALE): Promise<Buffer> {
  const { GIFEncoder, quantize, applyPalette } = gifenc;
  const encoder = GIFEncoder();
  for (let f = 0; f < DONE_FRAMES; f++) {
    const img = rasterize(await toSvg(doneFrame(m, f)), scale);
    const rgba = new Uint8Array(img.pixels.buffer, img.pixels.byteOffset, img.pixels.byteLength);
    const palette = quantize(rgba, 256);
    const index = applyPalette(rgba, palette);
    encoder.writeFrame(index, img.width, img.height, { palette, delay: DONE_FRAME_MS, repeat: -1 });
  }
  encoder.finish();
  return Buffer.from(encoder.bytes());
}

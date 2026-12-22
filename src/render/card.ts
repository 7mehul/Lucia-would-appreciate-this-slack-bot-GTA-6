import { box, h, type El, type Style } from "./h.js";
import { TEXT_FONT, TITLE_FONT } from "./fonts.js";
import type { DoneCard, JobCard, Sender } from "./model.js";
import { personaSvg } from "./personas.js";
import { CARD_HEIGHT, CARD_WIDTH, theme } from "./theme.js";

// Our own heart shape (24x24 viewBox).
const HEART_PATH =
  "M12 21C12 21 3 15 3 8.8C3 5.6 5.5 3.5 8.2 3.5C10 3.5 11.3 4.5 12 5.8C12.7 4.5 14 3.5 15.8 3.5C18.5 3.5 21 5.6 21 8.8C21 15 12 21 12 21Z";

export function heart(size: number, color: string, style: Style = {}): El {
  return h("svg", { width: size, height: size, viewBox: "0 0 24 24", style }, h("path", { d: HEART_PATH, fill: color }));
}

function initialsOf(s: Sender): string {
  if (s.initials) return s.initials;
  const words = s.name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? "?";
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

function colorFor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return theme.avatarColors[hash % theme.avatarColors.length] ?? theme.avatarColors[0];
}

/** A rounded-square portrait with an amber frame: photo, illustration, or initials. */
function avatar(s: Sender, size: number): El {
  const ring: Style = {
    width: size,
    height: size,
    flexShrink: 0,
    boxSizing: "border-box",
    borderRadius: 16,
    border: `3px solid ${theme.amber}`,
    overflow: "hidden",
  };
  if (s.avatar) {
    return h("img", { src: s.avatar, width: size, height: size, style: { ...ring, objectFit: "cover" } });
  }
  if (s.persona) {
    return box({ ...ring, background: theme.amber }, personaSvg(s.persona, size - 6));
  }
  return box(
    {
      ...ring,
      background: colorFor(s.name),
      alignItems: "center",
      justifyContent: "center",
      color: theme.text,
      fontFamily: TEXT_FONT,
      fontWeight: 600,
      fontSize: Math.round(size * 0.34),
    },
    initialsOf(s),
  );
}

/** Shrink long objectives so they stay on one line. */
function titleSize(title: string): number {
  const n = title.length;
  if (n <= 16) return 48;
  if (n <= 20) return 44;
  if (n <= 24) return 38;
  return 33;
}

/** Keeps text to so many lines, ending in "…". With these limits the tallest card still fits its panel. */
const atMost = (lines: number): Style => ({ display: "block", lineClamp: lines, wordBreak: "break-word" });

/** Long names are cut, so "will appreciate this" always fits after them. */
function shortName(name: string): string {
  return name.length > 14 ? `${name.slice(0, 13).trimEnd()}…` : name;
}

/** Greek capitals drop their accents; other languages keep them. */
function capitals(text: string): string {
  return /\p{Script=Greek}/u.test(text) ? text.toLocaleUpperCase("el") : text.toUpperCase();
}

function stripe(): El {
  const band = (width: number, color: string) => box({ width, height: CARD_HEIGHT, background: color });
  return box(
    { position: "absolute", left: 0, top: 0, height: CARD_HEIGHT },
    band(7, theme.stripe[0]),
    band(6, theme.stripe[1]),
    band(5, theme.stripe[2]),
  );
}

function plusHeart(style: Style = {}): El {
  return box(
    { alignItems: "center", ...style },
    h("div", { style: { fontFamily: TEXT_FONT, fontWeight: 600, fontSize: 22, color: theme.coral, marginTop: -12, marginRight: 1 } }, "+"),
    heart(30, theme.coral),
  );
}

function frame(...children: El[]): El {
  return box(
    {
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      boxSizing: "border-box",
      position: "relative",
      flexDirection: "column",
      justifyContent: "center",
      padding: "28px 36px 28px 52px",
      background: theme.panel,
      color: theme.text,
      fontFamily: TEXT_FONT,
    },
    ...children,
  );
}

function titleRow(m: JobCard, titleColor: string, extra?: El): El {
  const title = capitals(m.objective);
  return box(
    { alignItems: "center" },
    avatar(m.sender, 76),
    h(
      "div",
      {
        style: {
          ...atMost(2),
          marginLeft: 20,
          flex: 1,
          fontFamily: TITLE_FONT,
          fontSize: titleSize(title),
          // Accents on capitals (Ö, Ł, Ễ) need a little more room between lines.
          lineHeight: /^[\x20-\x7e…]*$/.test(title) ? 1.05 : 1.2,
          letterSpacing: 0.5,
          color: titleColor,
        },
      },
      title,
    ),
    extra,
  );
}

/** The job card a person receives. */
export function jobCard(m: JobCard): El {
  return frame(
    stripe(),
    titleRow(m, theme.text),
    box(
      { alignItems: "center", marginTop: 22 },
      plusHeart(),
      h("div", { style: { ...atMost(1), marginLeft: 12, flex: 1, fontSize: 27, fontWeight: 500 } }, `${shortName(m.sender.name)} ${m.line}`),
    ),
    h("div", { style: { ...atMost(2), marginTop: 12, fontSize: 22, lineHeight: 1.35, color: theme.detail } }, m.detail),
    h("div", { style: { ...atMost(1), marginTop: 10, fontSize: 17, color: theme.meta } }, m.meta),
  );
}

// ---------- Completion animation ----------

export const DONE_FRAMES = 32;
export const DONE_FRAME_MS = 40;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
const progress = (f: number, start: number, end: number) => clamp01((f - start) / (end - start));

/** 0 before `start`, then overshoots to 1.35 and settles at 1. */
function popScale(f: number, start: number): number {
  if (f < start) return 0;
  const grow = progress(f, start, start + 6);
  if (grow < 1) return 0.2 + 1.15 * easeOut(grow);
  return 1.35 - 0.35 * easeOut(progress(f, start + 6, start + 10));
}

// Hearts rise through the empty right side of the card (x ≥ 440), clear of the text.
const FLOATING_HEARTS = [
  { x: 470, start: 0, size: 22 },
  { x: 560, start: 2, size: 16 },
  { x: 610, start: 5, size: 24 },
  { x: 500, start: 8, size: 14 },
  { x: 590, start: 11, size: 18 },
  { x: 445, start: 14, size: 20 },
];

function floatingHearts(f: number): El[] {
  const out: El[] = [];
  for (const spec of FLOATING_HEARTS) {
    const p = progress(f, spec.start, spec.start + 16);
    if (p <= 0 || p >= 1) continue;
    const opacity = p < 0.2 ? p / 0.2 : 1 - (p - 0.2) / 0.8;
    const top = CARD_HEIGHT - 40 - 130 * easeOut(p);
    out.push(heart(spec.size, theme.coral, { position: "absolute", left: spec.x, top, opacity }));
  }
  return out;
}

/** One frame of the +♥ completion animation. The last frame is the resting state. */
export function doneFrame(m: DoneCard, f: number): El {
  const pill = popScale(f, 12);
  const thanksIn = easeOut(progress(f, 4, 10));
  const repIn = easeOut(progress(f, 9, 14));
  const repCount = Math.round(m.rep * easeOut(progress(f, 10, 22)));

  return frame(
    stripe(),
    ...floatingHearts(f),
    titleRow(
      m,
      theme.textDim,
      box(
        {
          marginLeft: 16,
          padding: "6px 16px",
          borderRadius: 999,
          background: theme.amber,
          color: theme.amberInk,
          fontWeight: 600,
          fontSize: 17,
          opacity: pill > 0 ? 1 : 0,
          transform: `scale(${pill || 0.01})`,
        },
        "DONE",
      ),
    ),
    box(
      { alignItems: "center", marginTop: 22 },
      plusHeart({ transform: `scale(${popScale(f, 0) || 0.01})` }),
      h(
        "div",
        { style: { ...atMost(2), marginLeft: 12, flex: 1, fontSize: 27, fontWeight: 500, opacity: thanksIn, transform: `translateX(${(1 - thanksIn) * 12}px)` } },
        `${shortName(m.sender.name)} ${m.thanks}`,
      ),
    ),
    box(
      { alignItems: "baseline", marginTop: 14, opacity: repIn, transform: `translateY(${(1 - repIn) * 10}px)` },
      h("div", { style: { fontFamily: TITLE_FONT, fontSize: 32, letterSpacing: 0.5, color: theme.amber } }, `+${repCount} REP`),
      h("div", { style: { marginLeft: 16, fontSize: 18, color: theme.meta } }, `Level ${m.level} · ${m.streakDays}-day streak`),
    ),
    h("div", { style: { ...atMost(1), marginTop: 10, fontSize: 17, color: theme.meta } }, m.meta),
  );
}

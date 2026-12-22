import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Font } from "satori";

// Open-license (OFL) fonts shipped via npm. Satori reads WOFF but not WOFF2.
function load(specifier: string): Buffer {
  return readFileSync(fileURLToPath(import.meta.resolve(specifier)));
}

const anton = (name: string, subset: string): Font => ({
  name,
  data: load(`@fontsource/anton/files/anton-${subset}-400-normal.woff`),
  weight: 400,
  style: "normal",
});

const inter = (name: string, subset: string, weight: 400 | 500 | 600 | 700): Font => ({
  name,
  data: load(`@fontsource/inter/files/inter-${subset}-${weight}-normal.woff`),
  weight,
  style: "normal",
});

/**
 * Each file only holds some letters, so each one needs its own name: Satori uses a single file
 * per name and weight, and goes down the list of names for letters the first one doesn't have.
 */
const INTER_SUBSETS = {
  Inter: "latin",
  "Inter Latin Ext": "latin-ext",
  "Inter Vietnamese": "vietnamese",
  "Inter Cyrillic": "cyrillic",
  "Inter Cyrillic Ext": "cyrillic-ext",
  "Inter Greek": "greek",
} as const;

/** Body text. */
export const TEXT_FONT = Object.keys(INTER_SUBSETS).join(", ");
/** Titles: Anton, or bold Inter for the alphabets Anton doesn't have. */
export const TITLE_FONT = "Anton, Anton Latin Ext, Anton Vietnamese, Bold Cyrillic, Bold Cyrillic Ext, Bold Greek";

let cached: Font[] | undefined;

export function fonts(): Font[] {
  cached ??= [
    anton("Anton", "latin"),
    anton("Anton Latin Ext", "latin-ext"),
    anton("Anton Vietnamese", "vietnamese"),
    ...Object.entries(INTER_SUBSETS).flatMap(([name, subset]) => ([400, 500, 600] as const).map((weight) => inter(name, subset, weight))),
    inter("Bold Cyrillic", "cyrillic", 700),
    inter("Bold Cyrillic Ext", "cyrillic-ext", 700),
    inter("Bold Greek", "greek", 700),
  ];
  return cached;
}

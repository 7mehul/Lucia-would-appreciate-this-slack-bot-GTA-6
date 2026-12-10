import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Font } from "satori";

// Open-license (OFL) fonts shipped via npm. Satori reads WOFF but not WOFF2.
function load(specifier: string): Buffer {
  return readFileSync(fileURLToPath(import.meta.resolve(specifier)));
}

let cached: Font[] | undefined;

export function fonts(): Font[] {
  cached ??= [
    { name: "Anton", data: load("@fontsource/anton/files/anton-latin-400-normal.woff"), weight: 400, style: "normal" },
    { name: "Anton", data: load("@fontsource/anton/files/anton-latin-ext-400-normal.woff"), weight: 400, style: "normal" },
    { name: "Inter", data: load("@fontsource/inter/files/inter-latin-400-normal.woff"), weight: 400, style: "normal" },
    { name: "Inter", data: load("@fontsource/inter/files/inter-latin-ext-400-normal.woff"), weight: 400, style: "normal" },
    { name: "Inter", data: load("@fontsource/inter/files/inter-latin-500-normal.woff"), weight: 500, style: "normal" },
    { name: "Inter", data: load("@fontsource/inter/files/inter-latin-ext-500-normal.woff"), weight: 500, style: "normal" },
    { name: "Inter", data: load("@fontsource/inter/files/inter-latin-600-normal.woff"), weight: 600, style: "normal" },
  ];
  return cached;
}

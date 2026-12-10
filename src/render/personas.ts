// Illustrated avatars for the made-up people in demos and previews. Real jobs use the
// person's actual profile photo; these are only for "Priya", "Marcus" and friends.

import { h, type El } from "./h.js";

export type PersonaKey = "priya" | "marcus" | "future-you" | "crew";

interface Look {
  bg: string;
  skin: string;
  skinShade: string;
  hair: string;
  shirt: string;
}

const looks: Record<Exclude<PersonaKey, "crew">, Look> = {
  priya: { bg: "#f6c6d3", skin: "#c98b62", skinShade: "#b07650", hair: "#2b1d18", shirt: "#534ab7" },
  marcus: { bg: "#bfe3e6", skin: "#8a5a3c", skinShade: "#744a30", hair: "#1e1714", shirt: "#ef9f27" },
  "future-you": { bg: "#fbe0a8", skin: "#e3b48f", skinShade: "#cf9d78", hair: "#6b4a2f", shirt: "#d4537e" },
};

const ink = "#2a1f1a";

function face(look: Look, extras: { back?: El[]; front?: El[] }): El[] {
  return [
    h("rect", { width: 96, height: 96, fill: look.bg }),
    ...(extras.back ?? []),
    h("path", { d: "M12 96 C12 76 28 67 48 67 C68 67 84 76 84 96 Z", fill: look.shirt }),
    h("rect", { x: 41, y: 54, width: 14, height: 16, rx: 4, fill: look.skinShade }),
    h("ellipse", { cx: 48, cy: 42, rx: 17, ry: 20, fill: look.skin }),
    ...(extras.front ?? []),
  ];
}

const eyes = [h("circle", { cx: 41.5, cy: 43, r: 2.2, fill: ink }), h("circle", { cx: 54.5, cy: 43, r: 2.2, fill: ink })];
const smile = h("path", { d: "M42 51 Q48 56.5 54 51", fill: "none", stroke: ink, "stroke-width": 2.2, "stroke-linecap": "round" });

function parts(key: PersonaKey): El[] {
  if (key === "crew") {
    // Three little heads: the whole team.
    const person = (x: number, y: number, s: number, color: string) => [
      h("circle", { cx: x, cy: y, r: 9 * s, fill: color }),
      h("path", { d: `M${x - 15 * s} ${y + 30 * s} C${x - 15 * s} ${y + 14 * s} ${x + 15 * s} ${y + 14 * s} ${x + 15 * s} ${y + 30 * s} Z`, fill: color }),
    ];
    return [
      h("rect", { width: 96, height: 96, fill: "#fbe0a8" }),
      ...person(28, 44, 0.85, "#d4537e"),
      ...person(68, 44, 0.85, "#534ab7"),
      ...person(48, 38, 1.05, "#0f6e56"),
    ];
  }
  const look = looks[key];
  if (key === "priya") {
    return face(look, {
      back: [h("path", { d: "M29 44 C26 22 38 16 48 16 C60 16 71 22 68 44 L71 72 C64 76 58 72 58 66 L38 66 C38 72 32 76 25 72 Z", fill: look.hair })],
      front: [
        h("path", { d: "M31 40 C30 24 40 19 49 19 C58 19 67 25 66 40 C60 31 50 28 41 32 C37 34 34 37 31 40 Z", fill: look.hair }),
        ...eyes,
        smile,
      ],
    });
  }
  if (key === "marcus") {
    const curls = [
      [33, 31, 7],
      [39, 24, 7.5],
      [48, 21, 8],
      [57, 24, 7.5],
      [63, 31, 7],
      [44, 27, 6],
      [52, 27, 6],
    ].map(([cx, cy, r]) => h("circle", { cx, cy, r, fill: look.hair }));
    return face(look, {
      front: [
        ...curls,
        h("path", { d: "M34 48 C35 60 42 63 48 63 C54 63 61 60 62 48 C58 54 38 54 34 48 Z", fill: look.hair }),
        ...eyes,
        h("path", { d: "M43 54 Q48 57 53 54", fill: "none", stroke: "#f2e6da", "stroke-width": 2, "stroke-linecap": "round" }),
      ],
    });
  }
  // Future you: same face, cooler sunglasses.
  return face(look, {
    front: [
      h("path", { d: "M31 38 C31 23 40 20 49 20 C59 20 66 25 65 38 C62 30 55 27 48 28 C41 28 35 31 31 38 Z", fill: look.hair }),
      h("rect", { x: 34, y: 38, width: 13, height: 9, rx: 3, fill: ink }),
      h("rect", { x: 50, y: 38, width: 13, height: 9, rx: 3, fill: ink }),
      h("rect", { x: 46, y: 40, width: 5, height: 2, fill: ink }),
      smile,
    ],
  });
}

/** The persona as an inline SVG, `size` px square. */
export function personaSvg(key: PersonaKey, size: number): El {
  return h("svg", { width: size, height: size, viewBox: "0 0 96 96" }, ...parts(key));
}

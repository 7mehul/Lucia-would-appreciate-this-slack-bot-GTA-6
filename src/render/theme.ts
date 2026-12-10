// Crew's own look: warm charcoal, a pink/coral/amber stripe, coral hearts.
export const theme = {
  bg: "#1f1b16",
  /** The card panel sits over the map, slightly see-through. */
  panel: "rgba(31, 27, 22, 0.9)",
  text: "#ffffff",
  textDim: "#b4b2a9",
  detail: "#d3d1c7",
  meta: "#8a8780",
  stripe: ["#d4537e", "#f0997b", "#ef9f27"] as const,
  coral: "#f0997b",
  amber: "#ef9f27",
  amberInk: "#412402",
  avatarColors: ["#d4537e", "#534ab7", "#0f6e56", "#185fa5", "#993c1d", "#3b6d11"] as const,
};

// Logical sizes. Images are rendered at SCALE x for sharp text on retina screens.
// The card panel (CARD_*) sits on a map backdrop that shows around its edges (CANVAS_*).
export const CARD_WIDTH = 680;
export const CARD_HEIGHT = 300;
export const PANEL_X = 24;
export const PANEL_Y = 46;
export const CANVAS_WIDTH = CARD_WIDTH + PANEL_X * 2;
export const CANVAS_HEIGHT = CARD_HEIGHT + PANEL_Y + 22;
export const SCALE = 2;

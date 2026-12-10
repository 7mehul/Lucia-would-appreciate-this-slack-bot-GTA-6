// Crew's own look: warm charcoal, a pink/coral/amber stripe, coral hearts.
export const theme = {
  bg: "#1f1b16",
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

// Logical card size. Images are rendered at SCALE x for sharp text on retina screens.
export const CARD_WIDTH = 680;
export const CARD_HEIGHT = 300;
export const SCALE = 2;

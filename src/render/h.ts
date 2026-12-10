// A tiny element builder for Satori, so we don't need React or JSX.
export type Style = Record<string, string | number>;

export interface El {
  type: string;
  props: Record<string, unknown>;
  key: null;
}

type Child = El | string | number | null | false | undefined;

export function h(type: string, props: Record<string, unknown> | null, ...children: Child[]): El {
  const kids = children.filter((c): c is El | string | number => c !== null && c !== false && c !== undefined);
  return {
    type,
    key: null,
    props: {
      ...(props ?? {}),
      children: kids.length === 0 ? undefined : kids.length === 1 ? kids[0] : kids,
    },
  };
}

/** A flex row/column `div`. Satori needs `display: flex` on any div with more than one child. */
export function box(style: Style, ...children: Child[]): El {
  return h("div", { style: { display: "flex", ...style } }, ...children);
}

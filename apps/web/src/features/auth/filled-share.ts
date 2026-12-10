/** The share of `values` that isn't empty, 0 to 1: how far along a form is, for the hub beside it. */
export const filledShare = (values: readonly (string | undefined)[]): number =>
  values.filter(Boolean).length / values.length;

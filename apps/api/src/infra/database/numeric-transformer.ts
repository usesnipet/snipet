import type { ValueTransformer } from "typeorm";

/** pg returns numeric and bigint as strings, to keep their precision; prices and byte sizes fit a number. */
export const numericTransformer: ValueTransformer = {
  to: (value: number | null) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};

import type { FactoryProvider } from "@nestjs/common";

/** A class used as a Nest token, abstract ones (the core's stores) included. */
type Token = abstract new (...args: never[]) => unknown;

/** The instances Nest injects for a tuple of tokens. */
type InstancesOf<D extends readonly Token[]> = { -readonly [K in keyof D]: InstanceType<D[K]> };

/**
 * A provider for a core class, which has no Nest decorators: built from the
 * `inject` tokens in its constructor's order, then `extra` for the parameters
 * after them (a Logger, say). tsc rejects tokens out of the constructor's order.
 */
export function factoryOf<T, const D extends readonly Token[], E extends unknown[] = []>(
  type: new (...args: [...InstancesOf<D>, ...E]) => T,
  inject: D,
  ...extra: E
): FactoryProvider<T> {
  return {
    provide: type,
    useFactory: (...deps: InstancesOf<D>) => new type(...deps, ...extra),
    inject: [...inject],
  };
}

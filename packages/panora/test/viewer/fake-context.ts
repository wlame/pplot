import type { Ctx2D } from "../../src/viewer/render";

/** One recorded use of the fake context: a method call, or a property write as "set <name>". */
export interface RecordedCall {
  op: string;
  args: unknown[];
}

export type FakeContext = Ctx2D & { calls: RecordedCall[] };

/** Width the fake reports for one character. */
export const FAKE_CHAR_WIDTH = 7;

/**
 * A stand-in for a canvas context that records everything done to it.
 *
 * It is a `Proxy`: an object that intercepts every property read and write. Any method name
 * becomes a recording function, so the fake never needs updating when drawing code uses
 * another canvas method.
 */
export function fakeContext(): FakeContext {
  const calls: RecordedCall[] = [];
  const target: Record<string, unknown> = {};
  return new Proxy(target, {
    get(_target, name) {
      if (name === "calls") return calls;
      if (typeof name !== "string") return undefined;
      if (name in target) return target[name];
      return (...args: unknown[]) => {
        calls.push({ op: name, args });
        if (name === "measureText") return { width: [...String(args[0])].length * FAKE_CHAR_WIDTH };
        return undefined;
      };
    },
    set(_target, name, value) {
      if (typeof name === "string") {
        target[name] = value;
        calls.push({ op: `set ${name}`, args: [value] });
      }
      return true;
    },
  }) as unknown as FakeContext;
}

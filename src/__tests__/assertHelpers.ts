import assert from "node:assert/strict";
import type { Mock } from "node:test";
import { isDeepStrictEqual } from "node:util";

// The bits of a node:test mock.fn()/mock.method() these helpers read.
interface CallLog { mock: { calls: { arguments: unknown[] }[] } }

// Each call's argument list.
export const callArgs = (fn: CallLog) => fn.mock.calls.map(c => c.arguments);

// Passes if any call's arguments deep-equal `expected`.
export function assertCalledWith(fn: CallLog, ...expected: unknown[]) {
  const calls = callArgs(fn);
  assert.ok(calls.some(args => isDeepStrictEqual(args, expected)), `expected a call with ${JSON.stringify(expected)}, got ${JSON.stringify(calls)}`);
}

// Passes if an item of `items` deep-equals `expected`.
export function assertContainsEqual(items: readonly unknown[], expected: unknown) {
  assert.ok(items.some(i => isDeepStrictEqual(i, expected)), `expected ${JSON.stringify(items)} to contain ${JSON.stringify(expected)}`);
}

// Jest's objectContaining/toMatchObject for one level: `actual` has every key of `expected` (like Jest, a key expected
// as undefined must still be present), each deep-equal (arrays compared whole).
// Not assert.partialDeepStrictEqual, which also treats nested arrays and objects as subsets.
export function objectContains(actual: unknown, expected: object) {
  return typeof actual === "object" && actual !== null && Object.entries(expected).every(([k, v]) => k in actual && isDeepStrictEqual((actual as Record<string, unknown>)[k], v));
}

export function assertObjectContains(actual: unknown, expected: object) {
  assert.ok(objectContains(actual, expected), `expected ${JSON.stringify(actual)} to contain ${JSON.stringify(expected)}`);
}

// toHaveBeenCalledWith(expect.objectContaining(expected)): some call with one argument that contains `expected`.
export function assertCalledWithMatching(fn: CallLog, expected: object) {
  const calls = callArgs(fn);
  assert.ok(calls.some(args => args.length === 1 && objectContains(args[0], expected)), `expected a call containing ${JSON.stringify(expected)}, got ${JSON.stringify(calls)}`);
}

// A node:test mock function, as far as these helpers need it.
interface MockFn { mock: { resetCalls(): void; callCount(): number; mockImplementationOnce(impl: (...args: any[]) => any, onCall?: number): void } }
const isMockFn = (v: unknown): v is MockFn => typeof v === "function" && typeof (v as any).mock?.resetCalls === "function";

// jest.clearAllMocks for the given mock functions, or every mock function property of the given objects.
// Like Jest, implementations stay; only the recorded calls go.
export function clearCalls(...targets: unknown[]) {
  for (const t of targets) {
    if (isMockFn(t)) t.mock.resetCalls();
    else if (t && typeof t === "object") Object.values(t).forEach(v => { if (isMockFn(v)) v.mock.resetCalls(); });
  }
}

// Chained mockReturnValueOnce/mockResolvedValueOnce: queue one implementation per upcoming call, in order.
export function queueOnce(fn: MockFn, ...impls: ((...args: any[]) => any)[]) {
  const start = fn.mock.callCount();
  impls.forEach((impl, i) => fn.mock.mockImplementationOnce(impl, start + i));
}

// Any function signature, for mock.fn<AnyFn>() stubs whose implementation changes per test.
export type AnyFn = (...args: any[]) => any;

// The node:test mock behind something typed as the real function (e.g. a test/mocks module reached by its package name).
export const mocked = (fn: unknown) => fn as Mock<AnyFn>;

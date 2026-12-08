import { mock } from "node:test";

export const Dimensions = {
  get: mock.fn(() => ({ width: 1920, height: 1080 })),
  addEventListener: mock.fn(() => ({ remove: mock.fn() }))
};
export const Platform = { OS: "android", isTV: true, select: (o) => o.android ?? o.default };

// Runs every test file (src/**/__tests__/**/*.test.ts) under node:test.
//
//   yarn test                                   all tests
//   yarn test src/helpers/__tests__/PlanSync.test.ts   only the given files or folders
//   yarn test --test-name-pattern="PlanSync"    other flags go straight to `node --test` (use the --flag=value form)
//
// test/node-test-hooks.mjs transpiles the app's .ts/.tsx with `typescript` and maps react-native, react-native-fs,
// async-storage, @sentry/react-native, @react-native-firebase/analytics, @churchapps/content-providers and @env to
// test/mocks/. The app build (Metro/EAS) never loads any of this.
//
// Writing tests:
// - describe/it/before*/after*/mock come from "node:test"; assertions from "node:assert/strict".
//   Shared helpers: src/__tests__/assertHelpers.ts (assertCalledWith, assertCalledWithMatching, clearCalls, queueOnce...).
// - Mock a module with mock.module("<specifier>", { exports: { ... } }) (never namedExports/defaultExport), then load the
//   code under test with `await import()`. Export every name the loaded code imports (add undefined stubs);
//   `import x from` needs exports: { default: ... }. Use `import type` for type-only imports in tests.
// - To keep part of a real module (jest.requireActual): register the other mocks, `await import()` the real module,
//   then spread it into mock.module.
// - mock.fn() for stubs; mock.method(obj, "name", impl) to spy, restoring that spy with .mock.restore().
//   mock.restoreAll() also undoes mock.module(), so don't use it. fn.mock.resetCalls() clears calls (clearCalls helper);
//   chained *Once results go through queueOnce so they run in order.
// - assert.deepEqual is strict about undefined properties Jest ignored: match the real shape.
// - Table tests (it.each): a for loop producing one it() per case, with the same names.
import { spawnSync } from "node:child_process";
import { globSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const filters = args.filter(a => !a.startsWith("-")).map(a => path.relative(root, path.resolve(a)));
const flags = args.filter(a => a.startsWith("-"));

const files = globSync("src/**/__tests__/**/*.test.ts", { cwd: root })
  .filter(f => filters.length === 0 || filters.some(p => f === p || f.startsWith(p + path.sep)))
  .sort();
if (files.length === 0) {
  console.error("No node:test files matched.");
  process.exit(1);
}

const result = spawnSync(process.execPath, [
  "--import", "./test/node-test-hooks.mjs",
  "--experimental-test-module-mocks",
  "--disable-warning=ExperimentalWarning",
  "--enable-source-maps",
  "--test",
  ...flags,
  ...files
], { cwd: root, stdio: "inherit" });
process.exit(result.status ?? 1);

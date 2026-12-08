// Module hooks for `yarn test` only (loaded with --import by test/run-node-tests.mjs; Metro and EAS never see it).
// They let node:test load the app's TypeScript the way babel-jest used to:
// - .ts/.tsx under the project (not node_modules) are transpiled with the existing `typescript` devDependency
//   (transpileModule: no type check, JSX via react/jsx-runtime, type-only imports dropped).
// - Specifiers without an extension, or pointing at a folder, get .ts/.tsx/.js or /index.* added.
// - The specifiers the old Jest config mapped are sent to test/mocks/ (plus @env, which babel's dotenv plugin inlined).
// - JSON imported without `with { type: "json" }` and runtime require() calls in app code keep working.
// Per-test overrides use mock.module() from node:test on top of this.
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const mocks = new URL("./mocks/", import.meta.url);
const redirects = {
  "react-native": "react-native.mjs",
  "react-native-fs": "react-native-fs.mjs",
  "@react-native-async-storage/async-storage": "async-storage.mjs",
  "@sentry/react-native": "sentry.mjs",
  "@react-native-firebase/analytics": "firebase-analytics.mjs",
  "@churchapps/content-providers": "content-providers.mjs",
  "@env": "env.mjs"
};
const suffixes = [".ts", ".tsx", ".js", "/index.ts", "/index.tsx", "/index.js"];
const projectRoot = pathToFileURL(fileURLToPath(new URL("../", import.meta.url))).href;
const isAppSource = (url) => url.startsWith(projectRoot) && !url.includes("/node_modules/") && /\.tsx?$/.test(new URL(url).pathname);

function resolveWithSuffix(specifier, context, nextResolve) {
  try {
    return nextResolve(specifier, context);
  } catch (err) {
    if (err?.code !== "ERR_MODULE_NOT_FOUND" && err?.code !== "ERR_UNSUPPORTED_DIR_IMPORT") throw err;
    for (const suffix of suffixes) {
      try { return nextResolve(specifier + suffix, context); } catch { /* try the next one */ }
    }
    throw err;
  }
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(redirects, specifier)) return { url: new URL(redirects[specifier], mocks).href, shortCircuit: true };
    const result = resolveWithSuffix(specifier, context, nextResolve);
    // App code imports JSON without an import attribute (Metro and babel allow it).
    if (result.url.endsWith(".json") && context.parentURL && isAppSource(context.parentURL) && context.conditions?.includes("import")) {
      return { ...result, importAttributes: { ...context.importAttributes, type: "json" } };
    }
    return result;
  },
  load(url, context, nextLoad) {
    if (!isAppSource(url)) return nextLoad(url, context);
    const { source } = nextLoad(url, { ...context, format: "module" });
    const fileName = fileURLToPath(url);
    let { outputText } = ts.transpileModule(String(source), {
      fileName,
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        inlineSourceMap: true,
        inlineSources: true
      }
    });
    // A few app files call require() at runtime (package.json version); give them one. Same line, so line numbers hold.
    if (/\brequire\(/.test(outputText)) {
      outputText = `import { createRequire as __createRequire } from "node:module"; const require = __createRequire(${JSON.stringify(url)}); ` + outputText;
    }
    return { format: "module", source: outputText, shortCircuit: true };
  }
});

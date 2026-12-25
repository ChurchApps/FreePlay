import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pickLanguage } from "../languages";

const dir = path.resolve("src/i18n/locales");
const flatten = (node: Record<string, any>, prefix = ""): Record<string, string> => Object.assign({}, ...Object.entries(node).map(([k, v]) => (typeof v === "string" ? { [prefix + k]: v } : flatten(v, prefix + k + "."))));
const read = (file: string) => flatten(JSON.parse(readFileSync(path.join(dir, file), "utf8")));
const placeholders = (s: string) => (s.match(/{{\w+}}/g) || []).sort().join();

const files = readdirSync(dir).filter(f => f.endsWith(".json"));
const en = read("en.json");

describe("locale files", () => {
  for (const file of files) {
    it(`${file} has every string, with the same placeholders`, () => {
      const strings = read(file);
      assert.deepEqual(Object.keys(strings).sort(), Object.keys(en).sort());
      for (const key of Object.keys(en)) assert.equal(placeholders(strings[key]), placeholders(en[key]), key);
    });
  }

  it("are all switched on", () => {
    const source = readFileSync(path.resolve("src/i18n/index.ts"), "utf8");
    const enabled = source.match(/locales: Record<string, object> = { (.*) };/)![1].split(", ");
    assert.deepEqual(enabled.sort(), files.map(f => f.replace(".json", "")).sort());
  });
});

describe("pickLanguage", () => {
  const supported = ["en", "es", "id", "no", "tl"];
  const cases: [string, (string | null)[], string][] = [
    ["uses the TV's language", ["es"], "es"],
    ["skips a language we don't have", ["th", "es"], "es"],
    ["falls back to English", ["th", null], "en"],
    ["maps Norwegian Bokmål", ["nb"], "no"],
    ["maps Filipino", ["fil"], "tl"],
    ["maps the old Indonesian code", ["in"], "id"]
  ];
  for (const [name, languages, expected] of cases) it(name, () => assert.equal(pickLanguage(languages, supported), expected));
});

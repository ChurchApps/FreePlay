import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import i18n from "i18next";
import en from "../locales/en.json" with { type: "json" };

const t = i18n.createInstance();

before(async () => {
  await t.init({ resources: { en: { translation: en } }, lng: "en", interpolation: { escapeValue: false } });
});

describe("en auth screen strings", () => {
  for (const ns of ["providerOAuth", "providerDeviceAuth"]) {
    it(`${ns} shows the provider name and minutes`, () => {
      assert.ok(t.t(`${ns}.connectTo`, { name: "Go Curriculum" }).includes("Go Curriculum"));
      assert.ok(t.t(`${ns}.expiresIn`, { minutes: 14 }).includes("14"));
    });
  }
});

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

describe("en strings interpolate their placeholders", () => {
  const cases: { key: string; vars: Record<string, any>; expect: string[]; not?: string }[] = [
    { key: "providerFormLogin.loginTo", vars: { name: "B1" }, expect: ["B1"], not: "Login To" },
    { key: "providers.comingSoonAlert.message", vars: { name: "Lessons" }, expect: ["Lessons"], not: "Message" },
    { key: "providers.errorAlert.providerNotFound", vars: { name: "Lessons" }, expect: ["Lessons"] },
    { key: "providers.notSupported.message", vars: { name: "Lessons" }, expect: ["Lessons"], not: "Message" },
    { key: "planDownload.downloadingItem", vars: { current: 2, total: 5 }, expect: ["2", "5"], not: "Downloading Item" },
    { key: "providerDownload.downloadingItem", vars: { current: 2, total: 5 }, expect: ["2", "5"], not: "Downloading Item" },
    { key: "common.version", vars: { version: "9.9.9" }, expect: ["9.9.9"], not: "Version" },
    { key: "downloads.deleteConfirmTitle", vars: { name: "Lesson" }, expect: ["Lesson"] },
    { key: "providerSettings.disconnectConfirmTitle", vars: { name: "Lessons" }, expect: ["Lessons"] },
    { key: "addProvider.removeConfirmTitle", vars: { name: "Custom" }, expect: ["Custom"] }
  ];
  for (const c of cases) {
    it(`${c.key} includes ${c.expect.join(", ")}`, () => {
      const value = String(t.t(c.key, c.vars));
      for (const part of c.expect) assert.ok(value.includes(part), `"${value}" should include "${part}"`);
      if (c.not) assert.notEqual(value, c.not);
    });
  }
});

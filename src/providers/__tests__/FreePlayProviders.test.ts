import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { reexportedNames } from "../../../test/mocks/content-providers.mjs";

// The real provider registry, so the list is what the TV's Providers screen and Announcements picker get.
const realProviders = createRequire(import.meta.url)("../../../node_modules/@churchapps/content-providers/dist/index.cjs");
mock.module("../../../modules/mdns", { exports: { browse: mock.fn(async () => []) } });
mock.module("@churchapps/content-providers", { exports: { ...reexportedNames, ...realProviders } });

const { getFreePlayProviders } = await import("..");

describe("getFreePlayProviders", () => {
  it("offers the cloud storage providers FreePlay Admin offers (Dropbox, Google Drive, OneDrive)", () => {
    const ids = getFreePlayProviders().map(p => p.id);
    for (const id of ["dropbox", "googledrive", "onedrive"]) assert.ok(ids.includes(id), `${id} missing from ${ids.join(", ")}`);
  });
});

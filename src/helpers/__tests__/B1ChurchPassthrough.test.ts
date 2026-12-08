import { afterEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import type { ContentProviderAuthData } from "@churchapps/content-providers";
import { reexportedNames } from "../../../test/mocks/content-providers.mjs";

// The real package (its CommonJS build, as before), in place of the test/mocks stand-in.
const realProviders = createRequire(import.meta.url)("../../../node_modules/@churchapps/content-providers/dist/index.cjs");
mock.module("../../../modules/mdns", { exports: { browse: mock.fn(async () => []) } });
mock.module("@churchapps/content-providers", { exports: { ...reexportedNames, ...realProviders } });

const { getProvider } = await import("@churchapps/content-providers");

const auth: ContentProviderAuthData = {
  access_token: "b1-access-token",
  refresh_token: "b1-refresh-token",
  token_type: "Bearer",
  created_at: Math.floor(Date.now() / 1000),
  expires_in: 3600,
  scope: "plans"
};

const tomorrowIso = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T00:00:00.000Z`;
};

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("B1.Church passthrough in FreePlay", () => {
  it("browses B1 plans and plays an uncustomized Lessons.church lesson", async () => {
    globalThis.fetch = (async (url: unknown) => {
      const u = String(url);
      if (u.endsWith("/membership/groups/tag/ministry")) {
        return new Response(JSON.stringify([{ id: "m1", name: "Kids" }]), { status: 200 });
      }
      if (u.endsWith("/doing/planTypes/ministryId/m1")) {
        return new Response(JSON.stringify([{ id: "pt1", name: "Sunday Elementary" }]), { status: 200 });
      }
      if (u.endsWith("/doing/plans/types/pt1")) {
        return new Response(JSON.stringify([
          { id: "p1", name: "Week 1", serviceDate: tomorrowIso(), churchId: "ch1", contentId: "ven1", providerId: "lessonschurch", providerPlanId: "/lessons/p/s/l/ven1" }
        ]), { status: 200 });
      }
      if (u.includes("/venues/public/images?ids=ven1")) {
        return new Response(JSON.stringify([{ venueId: "ven1", lessonImage: "https://cdn.lessons.church/thumb.jpg" }]), { status: 200 });
      }
      if (u.endsWith("/doing/planFeed/presenter/ch1/p1")) {
        return new Response(JSON.stringify([
          {
            id: "hdr1",
            itemType: "header",
            label: "Lesson 1",
            children: [
              {
                id: "sec1",
                itemType: "section",
                relatedId: "sec1",
                label: "Opening",
                children: [{ id: "act1", itemType: "action", relatedId: "act1", label: "Countdown" }]
              }
            ]
          }
        ]), { status: 200 });
      }
      if (u.endsWith("/venues/public/feed/ven1")) {
        return new Response(JSON.stringify({
          lessonImage: "https://cdn.lessons.church/thumb.jpg",
          sections: [
            {
              id: "sec1",
              actions: [
                { id: "act1", actionType: "play", files: [{ id: "f1", name: "Countdown.mp4", url: "https://cdn.lessons.church/countdown.mp4", fileType: "video/mp4", seconds: 60 }] }
              ]
            }
          ]
        }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const b1 = getProvider("b1church");
    assert.notEqual(b1, null);

    const plans = await b1!.browse("/ministries/m1/pt1", auth);
    assert.equal(plans.length, 1);
    assert.equal(plans[0].thumbnail, "https://cdn.lessons.church/thumb.jpg");

    const playlist = await b1!.getPlaylist!("/ministries/m1/pt1/p1", auth);
    assert.deepEqual(playlist?.map((f) => [f.id, f.url, f.mediaType]), [
      ["f1", "https://cdn.lessons.church/countdown.mp4", "video"]
    ]);
  });

  it("passes through a B1 plan backed by Lessons.church via providerProxy and a custom church provider", async () => {
    const lessonsProvider = getProvider("lessonschurch")!;

    globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
      const u = String(url);
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;

      if (u.endsWith("/doing/plans/types/pt1")) {
        return new Response(JSON.stringify([
          { id: "p-lc-custom", name: "Customized LC", serviceDate: tomorrowIso(), churchId: "ch1", providerId: "lessonschurch", providerPlanId: "/lessons/p/s/l/ven2" },
          { id: "p-custom", name: "Custom Plan", serviceDate: tomorrowIso(), churchId: "ch1", providerId: "church-custom", providerPlanId: "/series/week1" }
        ]), { status: 200 });
      }
      if (u.endsWith("/doing/planFeed/presenter/ch1/p-lc-custom")) {
        return new Response(JSON.stringify([
          {
            id: "hdr1",
            itemType: "header",
            label: "Sunday",
            children: [
              { id: "pi1", itemType: "providerPresentation", label: "Bible Story", providerId: "lessonschurch", providerPath: "/lessons/p/s/l/ven2", providerContentPath: "0.0" }
            ]
          }
        ]), { status: 200 });
      }
      if (u.endsWith("/doing/planFeed/presenter/ch1/p-custom")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (u.endsWith("/doing/providerProxy/getPresentations")) {
        return new Response(JSON.stringify({ error: "Provider does not support presentations" }), { status: 400 });
      }
      if (u.endsWith("/doing/providerProxy/getInstructions") && body?.providerId === "lessonschurch") {
        const instructions = await lessonsProvider.getInstructions!(body.path, null);
        return new Response(JSON.stringify(instructions), { status: 200 });
      }
      if (u.endsWith("/doing/providerProxy/getPlaylist") && body?.providerId === "church-custom") {
        return new Response(JSON.stringify([
          { type: "file", id: "cf1", title: "Custom Video", url: "https://media.gracechurch.org/video.mp4", mediaType: "video", seconds: 90 }
        ]), { status: 200 });
      }
      // Upstream Lessons.church API endpoints called by real lessonsProvider
      if (u.endsWith("/venues/public/planItems/ven2")) {
        return new Response(JSON.stringify({
          venueName: "Elementary",
          items: [{ id: "sec0", itemType: "section", relatedId: "sec0", label: "Bible Story" }]
        }), { status: 200 });
      }
      if (u.endsWith("/venues/public/actions/ven2")) {
        return new Response(JSON.stringify({
          sections: [{ id: "sec0", name: "Bible Story", actions: [{ id: "act0", name: "Story Video", actionType: "play", seconds: 150 }] }]
        }), { status: 200 });
      }
      if (u.endsWith("/venues/public/feed/ven2")) {
        return new Response(JSON.stringify({
          lessonImage: "https://cdn.lessons.church/thumb2.jpg",
          sections: [{ id: "sec0", actions: [{ id: "act0", actionType: "play", content: "Story Video", files: [{ id: "lc-v2", name: "Story.mp4", url: "https://cdn.lessons.church/story2.mp4", fileType: "video/mp4", seconds: 150 }] }] }]
        }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const b1 = getProvider("b1church")!;

    const lcPlaylist = await b1.getPlaylist!("/ministries/m1/pt1/p-lc-custom", auth);
    assert.deepEqual(lcPlaylist?.map((f) => [f.id, f.url]), [
      ["act0-file", "https://cdn.lessons.church/story2.mp4"]
    ]);

    const customPlaylist = await b1.getPlaylist!("/ministries/m1/pt1/p-custom", auth);
    assert.deepEqual(customPlaylist?.map((f) => [f.id, f.url]), [
      ["cf1", "https://media.gracechurch.org/video.mp4"]
    ]);
  });
});

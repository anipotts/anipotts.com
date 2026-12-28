import { describe, expect, it } from "vitest";
import { RESUME_LIVE_KEY, readLiveResume } from "@anipotts/content/resume/link";
import { SAMPLE_RESUME } from "@anipotts/content/resume/sample";
import { RESUME_DRAFT_KEY, resumeApi, type ResumeBucket } from "./resume-api";
import type { ResumeAction, ResumeState } from "./resume-state";

const ORIGIN = "https://admin.anipotts.com";
const token = "a".repeat(64);

function bucket() {
  const objects = new Map<string, { value: string; etag: string }>();
  let made = 0;
  const fake: ResumeBucket = {
    get: async (key) => {
      const object = objects.get(key);
      return object
        ? { etag: object.etag, json: async () => JSON.parse(object.value) }
        : null;
    },
    put: async (key, value, { onlyIf }) => {
      const there = objects.get(key)?.etag;
      if (onlyIf && "etagMatches" in onlyIf && there !== onlyIf.etagMatches)
        return null;
      if (onlyIf instanceof Headers && onlyIf.get("If-None-Match") && there)
        return null;
      const etag = `etag-${++made}`;
      objects.set(key, { value, etag });
      return { etag };
    },
  };
  return { ...fake, objects };
}

function setup(publishing = true) {
  const drafts = bucket();
  const published = bucket();
  const stores = { drafts, published, publishing };
  const post = async (
    action: ResumeAction | string,
    text: string,
    etag: string | null,
    headers: Record<string, string> = {},
  ) => {
    const response = await resumeApi(
      new Request(`${ORIGIN}/api/editorial/resume`, {
        method: "POST",
        headers: {
          Origin: ORIGIN,
          Cookie: `__Host-editorial-csrf=${token}`,
          "X-Editorial-CSRF": token,
          "Content-Type": "application/json",
          ...headers,
        },
        body: JSON.stringify({ action, text, etag }),
      }),
      stores,
    );
    return {
      status: response.status,
      body: (await response.json()) as ResumeState & {
        error?: string;
        problems?: string[];
      },
    };
  };
  const live = () => {
    const object = published.objects.get(RESUME_LIVE_KEY);
    return object ? readLiveResume(JSON.parse(object.value)) : null;
  };
  return { drafts, published, stores, post, live };
}

describe("the resume endpoint", () => {
  it("saves privately, and puts words live only when asked", async () => {
    const { post, live, published } = setup();
    const saved = await post("save", SAMPLE_RESUME, null);
    expect(saved.body).toMatchObject({ text: SAMPLE_RESUME, live: null });
    expect(published.objects.size).toBe(0);

    const shown = await post("publish", SAMPLE_RESUME, saved.body.etag);
    expect(shown.body.live).toMatchObject({ isCurrent: true });
    expect(live()).toMatchObject({ text: SAMPLE_RESUME });

    const edited = await post("save", `${SAMPLE_RESUME}More`, shown.body.etag);
    expect(edited.body.live).toMatchObject({ isCurrent: false });
    expect(live()?.text).toBe(SAMPLE_RESUME);
  });
  it("keeps the link through updates and a break, until a new one is made", async () => {
    const { post, live, published } = setup();
    const first = await post("publish", SAMPLE_RESUME, null);
    const { code } = first.body.live!;
    const down = await post("take-down", "", "anything");
    expect(published.objects.get(RESUME_LIVE_KEY)!.value).not.toContain("Sam");
    expect(down.body).toMatchObject({ text: SAMPLE_RESUME, live: null });
    expect(live()).toBeNull();
    const back = await post("publish", SAMPLE_RESUME, down.body.etag);
    expect(back.body.live!.code).toBe(code);

    // Words not live yet stay that way when only the address changes.
    const moved = await post("new-link", "# Other", back.body.etag);
    expect(moved.body.live!.code).not.toBe(code);
    expect(live()).toMatchObject({
      code: moved.body.live!.code,
      text: SAMPLE_RESUME,
    });
  });
  it("refuses a phone number, an empty page and a paused publisher", async () => {
    const { post, live } = setup();
    const phone = await post("publish", `${SAMPLE_RESUME}555-010-0199`, null);
    expect(phone).toMatchObject({
      status: 422,
      body: { problems: ["Take out the phone number"] },
    });
    expect((await post("publish", "", null)).status).toBe(422);
    expect(live()).toBeNull();

    const paused = setup(false);
    expect((await paused.post("publish", SAMPLE_RESUME, null)).status).toBe(
      503,
    );
    expect((await paused.post("save", SAMPLE_RESUME, null)).status).toBe(200);
  });
  it("never saves over a newer copy or one it can't read", async () => {
    const { post, drafts, stores } = setup();
    const { body } = await post("save", "one", null);
    await post("save", "two", body.etag);
    expect(await post("save", "three", body.etag)).toMatchObject({
      status: 409,
      body: { error: "changed_elsewhere" },
    });
    expect((await post("save", "three", null)).status).toBe(409);

    await stores.drafts.put(RESUME_DRAFT_KEY, '{"version":9}', {
      httpMetadata: { contentType: "application/json" },
    });
    await expect(post("save", "four", null)).rejects.toThrow("unreadable");
    expect(drafts.objects.get(RESUME_DRAFT_KEY)!.value).toBe('{"version":9}');
  });
  it("keeps one of two first saves, and tells the other window", async () => {
    const { post, drafts } = setup();
    const both = await Promise.all([
      post("save", "one", null),
      post("save", "two", null),
    ]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    const kept = both.find(({ status }) => status === 200)!.body.text;
    expect(JSON.parse(drafts.objects.get(RESUME_DRAFT_KEY)!.value).text).toBe(
      kept,
    );
  });
  it.each([true, false])(
    "stays down when a publish began before the take-down (live before: %s)",
    async (wasLive) => {
      const { post, live, stores } = setup();
      const { body } = await post(
        wasLive ? "publish" : "save",
        SAMPLE_RESUME,
        null,
      );
      const { put } = stores.published;
      stores.published.put = async (...write) => {
        stores.published.put = put;
        await post("take-down", "", null);
        return put(...write);
      };
      const late = await post("publish", `${SAMPLE_RESUME}More`, body.etag);
      expect(late).toMatchObject({ status: 503, body: { error: "not_live" } });
      expect(live()).toBeNull();
    },
  );
  it("goes on from the saved words when the page couldn't change", async () => {
    const { post, live, stores } = setup();
    const { body } = await post("publish", SAMPLE_RESUME, null);
    const { put } = stores.published;
    const fail = () => {
      stores.published.put = async () => {
        stores.published.put = put;
        throw new Error("storage");
      };
    };
    fail();
    const edited = `${SAMPLE_RESUME}More`;
    const failed = await post("publish", edited, body.etag);
    expect(failed).toMatchObject({
      status: 503,
      body: {
        error: "not_live",
        text: edited,
        live: { code: body.live!.code, isCurrent: false },
      },
    });
    expect(live()!.text).toBe(SAMPLE_RESUME);
    // A new link that never reached the page is not used by the next update.
    fail();
    const moved = await post("new-link", edited, failed.body.etag);
    const again = await post("publish", edited, moved.body.etag);
    expect(again.body.live).toEqual({
      code: body.live!.code,
      isCurrent: true,
    });
    // An answer that got lost is not another window.
    expect((await post("save", edited, "older")).status).toBe(200);
  });
  it("needs the owner page's own token, and a request it knows", async () => {
    const { post, drafts } = setup();
    for (const [name, value] of [
      ["X-Editorial-CSRF", "b".repeat(64)],
      ["Origin", "https://example.com"],
    ] as const)
      expect((await post("save", "x", null, { [name]: value })).status).toBe(
        403,
      );
    expect((await post("erase", "x", null)).status).toBe(400);
    expect((await post("save", "x".repeat(20_001), null)).status).toBe(400);
    expect(drafts.objects.size).toBe(0);
  });
  it("draws the saved words as a private PDF", async () => {
    const { post, stores } = setup();
    await post("save", SAMPLE_RESUME, null);
    const response = await resumeApi(
      new Request(`${ORIGIN}/api/editorial/resume?pdf`),
      stores,
    );
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.text()).toMatch(/^%PDF-1\.4/u);
  });
});

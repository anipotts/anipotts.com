import { expect, it } from "vitest";
import { parseEditorialSource } from "@anipotts/content/editorial/source";
import { copiedSource, copyRecord } from "./copy-record";
import {
  forwardedSource,
  recordAddresses,
  setRecordAddress,
} from "./record-address";
import { typedAddress } from "./typed-text";

const article = `---
title: Synthetic
slug: synthetic-address
summary: Kept
status: published
published_at: 2026-01-01
tags: [kept]
---
Kept text.
`;
const project = `---
title: Synthetic
public_state: featured
homepage_placement: work
detail_path: /work/synthetic
---
`;

it("copies the text and leaves behind the address and everything public", () => {
  const copy = parseEditorialSource(
    copiedSource({ kind: "writing", id: "b" }, article, "Synthetic copy"),
  );
  expect(copy.data).toEqual({
    title: "Synthetic copy",
    summary: "Kept",
    status: "draft",
    tags: ["kept"],
  });
  expect(copy.body).toBe("Kept text.\n");
  expect(
    parseEditorialSource(
      copiedSource({ kind: "work", id: "b" }, project, "Synthetic copy"),
    ).data,
  ).toEqual({
    title: "Synthetic copy",
    public_state: "hidden",
    homepage_placement: "none",
    detail_path: "/work/b",
  });
});

it("takes the first free address", async () => {
  const tried: string[] = [];
  const copy = await copyRecord(
    { kind: "writing", id: "synthetic" },
    article,
    async ({ id }) => tried.push(id) === 3,
  );
  expect(tried).toEqual([
    "synthetic-copy",
    "synthetic-copy-2",
    "synthetic-copy-3",
  ]);
  expect(copy).toEqual({ kind: "writing", id: "synthetic-copy-3" });
});

it("sets an address without renaming the record", () => {
  const work = { kind: "work", id: "synthetic" } as const;
  const moved = setRecordAddress(work, project, "elsewhere");
  expect(parseEditorialSource(moved).data).toMatchObject({
    slug: "elsewhere",
    detail_path: "/work/elsewhere",
  });
  const back = parseEditorialSource(setRecordAddress(work, moved, "synthetic"));
  expect(back.data).not.toHaveProperty("slug");
  expect(back.data).toMatchObject({ detail_path: "/work/synthetic" });
  expect(typedAddress("Café, au lait!")).toBe("cafe-au-lait-");
});

it("keeps every published address, and only those, forwarding", () => {
  const work = { kind: "work", id: "synthetic" } as const;
  const addresses = (source: string) => recordAddresses(work, source);
  // What was typed on the way is not an address anyone has.
  const typing = setRecordAddress(work, project, "fir", project);
  const first = setRecordAddress(work, typing, "first", project);
  expect(addresses(first)).toEqual({ address: "first", former: ["synthetic"] });
  const second = setRecordAddress(work, first, "second", first);
  expect(addresses(second).former).toEqual(["synthetic", "first"]);
  // Going back takes the address out of the ones that forward.
  expect(addresses(setRecordAddress(work, second, "first", second))).toEqual({
    address: "first",
    former: ["synthetic", "second"],
  });
  // An earlier version put back keeps the live address working.
  expect(addresses(forwardedSource(work, project, second))).toEqual({
    address: "synthetic",
    former: ["first", "second"],
  });
  expect(
    parseEditorialSource(
      copiedSource({ kind: "work", id: "b" }, second, "Copy"),
    ).data,
  ).not.toHaveProperty("former_slugs");
});

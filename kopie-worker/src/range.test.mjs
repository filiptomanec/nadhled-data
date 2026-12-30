import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRange, rangeResponse } from "./range.mjs";

const body = new TextEncoder().encode("0123456789").buffer;

test("vrátí přesně požadovaný kus", async () => {
  const res = rangeResponse(body, "bytes=2-5");
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("content-range"), "bytes 2-5/10");
  assert.equal(await res.text(), "2345");
});

test("konec za souborem se zkrátí, rozsah mimo soubor je 416", () => {
  assert.deepEqual(parseRange("bytes=8-99", 10), { start: 8, end: 9 });
  assert.equal(rangeResponse(body, "bytes=10-12").status, 416);
  assert.equal(rangeResponse(body, "bytes=5-2").status, 416);
  assert.equal(rangeResponse(body, "bytes=-3").status, 416);
});

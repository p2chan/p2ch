import test from "node:test";
import assert from "node:assert/strict";
import PHRASES from "./phrases.json" with { type: "json" };
import { Dialogue } from "./dialogue.ts";

test("every dialogue entry is selectable as one complete line in source order", (t) => {
  let random = 0;
  t.mock.method(Math, "random", () => random);
  for (const outcome of Object.keys(PHRASES) as (keyof typeof PHRASES)[]) {
    const expected = Object.entries(PHRASES[outcome]).flatMap(
      ([speaker, lines]) => lines.map((line) => speaker + ": " + line),
    );
    assert.ok(expected.length);
    expected.forEach((text, index) => {
      random = (index + 0.5) / expected.length;
      assert.equal(Dialogue.pick(outcome), text);
    });
  }
});

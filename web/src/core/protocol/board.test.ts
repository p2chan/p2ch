import test from "node:test";
import assert from "node:assert/strict";
import { BoardCodec, ModerationCodec, Scope } from "../../proto.ts";

test("board deltas preserve empty envelopes, binary payloads and little-endian lengths", () => {
  const payload = Uint8Array.of(0, 255, 17);
  const delta = BoardCodec.encodeDelta(new Uint8Array(), [payload]);
  assert.deepEqual(delta, Uint8Array.of(0, 0, 0, 0, 3, 0, 0, 0, 0, 255, 17));
  assert.deepEqual(BoardCodec.splitChunks(delta), [new Uint8Array(), payload]);
});

test("a moderation envelope round-trips through the board codec", () => {
  const id = "ab".repeat(32);
  const scope = Scope.thread("d", id);
  assert.equal(scope, "d/" + id);
  const moderation = { version: 3n, cutoff: 1234567890123n, removed: [id] };
  const envelope = ModerationCodec.encode(
    scope,
    moderation,
    () => new Uint8Array(64),
  );
  const state = BoardCodec.encodeDelta(envelope, []);
  assert.deepEqual(BoardCodec.decodeBoard(scope, state), {
    moderation,
    posts: [],
  });
});

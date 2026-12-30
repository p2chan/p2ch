import test from "node:test";
import assert from "node:assert/strict";
import { updateRead } from "./watchlist.model.ts";

test("watch baseline, own replies, repeated polls and reading", () => {
  const item = { unread: [], mine: [2] };
  const posts = [1, 2, 3].map((no) => ({ no, id: String(no) }));
  assert.equal(updateRead(item, posts.slice(0, 1), false), 0);
  assert.equal(updateRead(item, posts, false), 1);
  assert.deepEqual(item.unread, ["3"]);
  assert.equal(updateRead(item, posts, false), 0);
  assert.deepEqual(item.unread, ["3"]);
  updateRead(item, posts, true);
  assert.deepEqual(item.unread, []);
});

test("removed replies leave the unread counter", () => {
  const item = { unread: ["old"], mine: [], seen: ["old"] };
  updateRead(item, [], false);
  assert.deepEqual(item.unread, []);
});

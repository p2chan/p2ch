import test from "node:test";
import assert from "node:assert/strict";
import { ComposerPresenter } from "./composer.presenter.ts";
import { EMPTY_BOARD } from "../../core/protocol/model.ts";
import type { Post } from "../../proto.ts";

const op: Post = {
  no: 42,
  id: "ab".repeat(32),
  subject: "",
  text: "hello",
  sage: false,
  images: [],
  power: 1,
  isLiked: false,
  rank: "",
  time: 1,
  raw: new Uint8Array(),
};

/** Подготавливает редактор с имитацией ошибки публикации или инициализации треда. */
function setup(failure?: "post" | "send") {
  const events: string[] = [];
  const presenter = new ComposerPresenter({
    view: {
      snapshot: () => ({
        key: "draft",
        text: "hello",
        subject: "",
        sage: true,
        files: [],
        gotoThread: true,
      }),
      clear: (key) => events.push("clear " + key),
    },
    client: {
      load: async () => ({ ...EMPTY_BOARD, posts: [op] }),
      /** Записывает адрес публикации и флаг Sage либо имитирует отказ ноды до подтверждения. */
      async post(scope, draft) {
        if (failure === "post") throw new Error("offline");
        events.push(scope, String(draft.sage));
        return op;
      },
      /** Имитирует создание контракта ответов после подтверждения первого поста. */
      async send() {
        if (failure === "send") throw new Error("offline");
        events.push("init");
      },
    },
    posted: () => events.push("watch"),
    /** Оставляет в журнале только события публикации и работы с черновиком. */
    status() {},
    compress: async () => [],
  });
  return { presenter, events };
}

test("sage is scoped to replies and only a new thread initializes an empty contract", async () => {
  const { presenter, events } = setup();
  assert.equal(await presenter.submit("d", 0), 42);
  assert.deepEqual(events, ["d", "false", "watch", "clear draft", "init"]);
  events.length = 0;
  assert.equal(await presenter.submit("d", 42), 42);
  assert.deepEqual(events, ["d/" + op.id, "true", "watch", "clear draft"]);
});

test("rejected posts keep the draft, a confirmed post is not retried on init failure", async () => {
  const rejected = setup("post");
  await assert.rejects(rejected.presenter.submit("d", 0), /offline/);
  assert.deepEqual(rejected.events, []);
  const partial = setup("send");
  await assert.rejects(partial.presenter.submit("d", 0), /#42 уже создан/);
  assert.deepEqual(partial.events, ["d", "false", "watch", "clear draft"]);
});

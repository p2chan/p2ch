import test from "node:test";
import assert from "node:assert/strict";
import type { Post } from "../../proto.ts";
import { EMPTY_BOARD } from "../../core/protocol/model.ts";
import { BoardModel } from "./board.model.ts";
import { BoardPresenter } from "./board.presenter.ts";

/** Создаёт текстовый пост с заданным временем для проверки сортировки каталога. */
function post(no: number, time = no, sage = false): Post {
  return {
    id: String(no),
    no,
    time,
    sage,
    subject: "",
    text: "",
    images: [],
    rank: "",
    power: 1,
    raw: new Uint8Array(),
    isLiked: false,
  };
}

test("sage and timestamps too far in the future do not bump threads", () => {
  const model = new BoardModel();
  const posts = [post(1), post(2)];
  model.replies.set("1", [post(3, 10, true), post(4, 1_000_000)]);
  assert.equal(model.page(posts, 0, 100).threads[0].op.no, 2);
  model.replies.get("1")!.push(post(5));
  assert.equal(model.page(posts, 0, 100).threads[0].op.no, 1);
});

test("board pagination keeps the last five replies and clamps a missing page", () => {
  const model = new BoardModel();
  const posts = Array.from({ length: 21 }, (_, i) => post(i + 10));
  model.replies.set(
    "10",
    Array.from({ length: 7 }, (_, i) => post(i)),
  );
  const { count, page, threads } = model.page(posts, 8);
  assert.deepEqual([count, page, threads.length], [2, 1, 1]);
  assert.deepEqual(
    threads[0].preview.map((p) => p.no),
    [2, 3, 4, 5, 6],
  );
  assert.equal(threads[0].omitted.length, 2);
});

test("an old request cannot overwrite the next page or its cache", async () => {
  let current = true;
  let renders = 0;
  const model = new BoardModel();
  const presenter = new BoardPresenter(
    {
      model,
      busy: () => false,
      refresh: async () => {},
      /** Не выводит сообщения о загрузке в тесте устаревшего перехода. */
      status() {},
      /** Пропускает восстановление прокрутки в тесте без DOM. */
      rendered() {},
      client: {
        subscribe: async () => {},
        /** Имитирует переход на другую страницу во время загрузки ответов. */
        async load(scope) {
          if (scope === "d") return { ...EMPTY_BOARD, posts: [post(1)] };
          current = false;
          model.replies.set("1", [post(3)]);
          return { ...EMPTY_BOARD, posts: [post(2)] };
        },
      },
    },
    {
      /** Считает отрисовки, чтобы обнаружить повторный вывод устаревшей страницы. */
      render() {
        renders++;
      },
    },
  );
  await presenter.show("d", 0, () => current);
  assert.equal(renders, 1);
  assert.equal(model.replies.get("1")?.[0].no, 3);
});

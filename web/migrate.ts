import { readFileSync } from "node:fs";
import { join } from "node:path";
import { concatBytes } from "@noble/hashes/utils.js";
import { connectOld, readOld } from "./old.ts";
import { BOARDS } from "./src/boards.ts";
import {
  ModerationCodec,
  Client,
  BoardCodec,
  MAX_IMAGE_POSTS,
  MAX_TEXT_POSTS,
  NO_LIKE,
  Scope,
} from "./src/proto.ts";
import type { Board, Post } from "./src/proto.ts";

const PARALLEL = 4;

const port = process.argv[2];
if (!/^\d+$/.test(port || "")) {
  console.error(
    "npm run migrate -- <порт ноды, куда записать: 7509 живая, 7510 черновая>",
  );
  process.exit(1);
}

const fresh = new Client(
  readFileSync(join(import.meta.dirname, "src", "contract.wasm")),
);
const problems: string[] = [];
const total = { found: 0, added: 0, rejected: 0 };

/** Проверяет, объясняют ли отсутствие поста правила модерации или заполненная квота его категории. */
function isRejected(post: Post, { moderation, posts }: Board) {
  const hasImages = post.images.length > 0;
  const rivals = posts.filter((item) => item.images.length > 0 === hasImages);
  return (
    post.time < moderation.cutoff ||
    ModerationCodec.banHashes(post).some((hash) =>
      moderation.removed.includes(hash),
    ) ||
    rivals.length >= (hasImages ? MAX_IMAGE_POSTS : MAX_TEXT_POSTS)
  );
}

/** Дописывает недостающие посты, сверяет результат и возвращает сохранившиеся записи. */
async function move(scope: string) {
  const { moderation, posts } = await readOld(scope);
  let board = await fresh.load(scope);
  if (!board) {
    await fresh.send(
      scope,
      BoardCodec.encodeDelta(new Uint8Array(), []),
      false,
    );
    board = await fresh.load(scope);
  }
  const before = new Set(board?.posts.map((post) => post.id));
  const missing = posts.filter(
    (post) => !before.has(post.id) && !(board && isRejected(post, board)),
  );
  if (missing.length) {
    await fresh.send(
      scope,
      BoardCodec.encodeDelta(
        new Uint8Array(),
        missing.map((post) => concatBytes(NO_LIKE, post.raw)),
      ),
      true,
    );
    board = await fresh.load(scope);
  }
  if (!board) throw new Error("не записалось на новый адрес");
  const { removed, cutoff } = board.moderation;
  if (
    moderation.cutoff > cutoff ||
    moderation.removed.some((hash) => !removed.includes(hash))
  ) {
    problems.push(
      `${scope}: удаления со старого адреса не перенесены, выполните npm run mod -- carry`,
    );
  }
  const after = new Set(board.posts.map((post) => post.id));
  const lost = posts.filter((post) => !after.has(post.id));
  const unexplained = lost.filter((post) => !isRejected(post, board));
  if (unexplained.length)
    problems.push(
      `${scope}: не перенеслись посты ${unexplained.map((post) => post.no).join(", ")}`,
    );
  total.found += posts.length;
  total.added += missing.filter((post) => after.has(post.id)).length;
  total.rejected += lost.length - unexplained.length;
  return posts.filter((post) => after.has(post.id));
}

/** Переносит контракты параллельно и собирает адреса тредов для следующего прохода. */
async function moveAll(scopes: string[]) {
  const threads: string[] = [];
  const waiting = [...scopes];
  const next = async () => {
    for (let scope = waiting.pop(); scope; scope = waiting.pop()) {
      try {
        for (const op of await move(scope))
          threads.push(Scope.thread(scope, op.id));
      } catch (error) {
        problems.push(
          `${scope}: ${error instanceof Error ? error.message : error}`,
        );
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, next));
  return threads;
}

await connectOld();
await fresh.connect(
  new URL(`ws://127.0.0.1:${port}/v1/contract/command`),
  () => {
    console.error(`Нода на порту ${port} отключилась`);
    process.exit(1);
  },
);
const threads = await moveAll(BOARDS.map(({ id }) => id));
await moveAll(threads);

console.log(
  `${new Date().toLocaleString("ru")}: досок ${BOARDS.length}, тредов ${threads.length}, постов ${total.found}, перенесено ${total.added}, не принято ${total.rejected}`,
);
for (const problem of problems) console.error(problem);
if (problems.length) console.error("Перенос неполный, сайт не обновлять");
process.exit(problems.length ? 1 : 0);

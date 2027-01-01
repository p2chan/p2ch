import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage } from "node:http";
import { join } from "node:path";
import { blake3 } from "@noble/hashes/blake3.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { BOARDS } from "../../boards.ts";
import { ModerationCodec, Scope } from "../../proto.ts";
import type { Board, Moderation, Post } from "../../proto.ts";

const PORT = 7520;
const HOST = `127.0.0.1:${PORT}`;
const ORIGIN = `http://${HOST}`;
const LIVE_PORT = "7509";
const MAX_BODY = 1024;
const CLOSED = 2n ** 64n - 1n;
const FILES: Record<string, [string, string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/panel.js": ["panel.js", "text/javascript; charset=utf-8"],
  "/panel.css": ["../../../assets/css/panel.css", "text/css; charset=utf-8"],
  "/themes/classic.css": [
    "../../../assets/css/themes/classic.css",
    "text/css; charset=utf-8",
  ],
  "/style.css": ["../../../assets/css/style.css", "text/css; charset=utf-8"],
};

/** Связывает запись ленты с доской, исходным тредом и наличием контракта ответов. */
interface Item {
  board: string;
  threadNo: number;
  opId: string;
  isOp: boolean;
  hasReplies: boolean;
  post: Post;
}

/** Параметры локальной панели и операции с нодой, доступные через команду модератора. */
interface PanelOptions {
  nodePort: string;
  seenFile: string;
  /** Обеспечивает подключение к выбранной ноде до загрузки ленты или удаления. */
  connect: () => Promise<void>;
  /** Возвращает состояние контракта либо null, если он ещё не создан. */
  load: (scope: string) => Promise<Board | null>;
  /** Применяет изменения к текущим правилам выбранной доски или треда. */
  moderate: (
    scope: string,
    change: (current: Moderation) => Partial<Moderation>,
  ) => Promise<unknown>;
}

/** Вычисляет идентификаторы вложений для поиска точных копий в ленте. */
function imageHashes(post: Post) {
  return post.images.map((image) => bytesToHex(blake3(image)));
}

/** Читает JSON из тела запроса панели и отклоняет слишком длинные сообщения. */
async function readJson(request: IncomingMessage) {
  let body = "";
  for await (const part of request) {
    body += part;
    if (body.length > MAX_BODY) throw new Error("Слишком большой запрос");
  }
  return JSON.parse(body || "{}");
}

/** Запускает локальный HTTP-сервер и ставит обновления ленты и удаления в общую очередь. */
export function startPanel({
  nodePort,
  seenFile,
  connect,
  load,
  moderate,
}: PanelOptions) {
  const feed = new Map<string, Item>();
  let queue: Promise<unknown> = Promise.resolve();

  /** Собирает посты со всех досок и сохраняет время первого появления для следующей проверки. */
  async function loadFeed() {
    await connect();
    const failed: string[] = [];
    const items: Item[] = [];
    await Promise.all(
      BOARDS.map(async ({ id: board }) => {
        const state = await load(board).catch(() => null);
        if (!state) failed.push(`/${board}/`);
        for (const op of state?.posts || []) {
          const base = { board, threadNo: op.no, opId: op.id };
          const thread = await load(Scope.thread(board, op.id)).catch(
            () => undefined,
          );
          if (thread === undefined) failed.push(`/${board}/${op.no}`);
          items.push({
            ...base,
            isOp: true,
            hasReplies: thread !== null,
            post: op,
          });
          for (const post of thread?.posts || [])
            items.push({ ...base, isOp: false, hasReplies: false, post });
        }
      }),
    );

    const seen: Record<string, number> = existsSync(seenFile)
      ? JSON.parse(readFileSync(seenFile, "utf8"))
      : {};
    const isFirstRun = !Object.keys(seen).length;
    const now = Date.now();
    const next = Object.fromEntries(
      items.map(({ post }) => [post.id, seen[post.id] || now]),
    );
    writeFileSync(
      seenFile,
      JSON.stringify(failed.length ? { ...seen, ...next } : next),
    );

    items.sort(
      (a, b) => next[b.post.id] - next[a.post.id] || b.post.time - a.post.time,
    );
    feed.clear();
    for (const item of items) feed.set(item.post.id, item);
    return {
      isLive: nodePort === LIVE_PORT,
      nodePort,
      failed,
      posts: items.map(({ board, threadNo, isOp, post }) => ({
        ...post,
        board,
        threadNo,
        isOp,
        isNew: !isFirstRun && !seen[post.id],
        images: post.images.length,
      })),
    };
  }

  /** Обновляет правила затронутых контрактов и возвращает идентификаторы записей, убранных из ленты. */
  async function removePost(id: string, isEverywhere: boolean) {
    const item = feed.get(id);
    if (!item) throw new Error("Этого поста уже нет в ленте. Обновите её.");
    await connect();
    const hashes = imageHashes(item.post);
    const copies = isEverywhere
      ? [...feed.values()].filter(({ post }) =>
          imageHashes(post).some((hash) => hashes.includes(hash)),
        )
      : [];
    const targets = [item, ...copies.filter((copy) => copy !== item)];

    const closed = new Set<string>();
    for (const { board, opId, isOp, hasReplies } of targets) {
      if (!isOp) continue;
      if (hasReplies)
        await moderate(Scope.thread(board, opId), () => ({ cutoff: CLOSED }));
      closed.add(opId);
    }

    const bans = new Map<string, string[]>();
    for (const { board, opId, isOp, post } of targets) {
      if (!isOp && closed.has(opId)) continue;
      const scope = isOp ? board : Scope.thread(board, opId);
      bans.set(scope, [
        ...(bans.get(scope) || hashes),
        ...ModerationCodec.banHashes(post),
      ]);
    }
    if (isEverywhere)
      for (const { id: board } of BOARDS)
        if (!bans.has(board)) bans.set(board, hashes);
    for (const [scope, banned] of bans)
      await moderate(scope, ({ removed }) => ({
        removed: [...removed, ...banned],
      }));

    const removed = [...feed.values()]
      .filter((entry) => targets.includes(entry) || closed.has(entry.opId))
      .map(({ post }) => post.id);
    for (const removedId of removed) feed.delete(removedId);
    return { removed };
  }

  const server = createServer(async (request, response) => {
    const send = (code: number, type: string, body: string | Uint8Array) => {
      response.writeHead(code, {
        "Content-Type": type,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Cross-Origin-Resource-Policy": "same-origin",
        "Content-Security-Policy":
          "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      });
      response.end(body);
    };
    const sendJson = (code: number, body: unknown) =>
      send(code, "application/json; charset=utf-8", JSON.stringify(body));

    if (request.headers.host !== HOST)
      return sendJson(403, { error: "Чужой адрес" });
    const path = request.url || "/";

    if (request.method === "GET") {
      const file = Object.hasOwn(FILES, path) && FILES[path];
      if (file)
        return send(
          200,
          file[1],
          readFileSync(join(import.meta.dirname, file[0])),
        );
      const [, id, index] = path.match(/^\/image\/([0-9a-f]{64})\/(\d)$/) || [];
      const image = feed.get(id)?.post.images[Number(index)];
      if (image)
        return send(
          200,
          image[0] === 0xff ? "image/jpeg" : "image/webp",
          image,
        );
      return sendJson(404, { error: "Не найдено" });
    }

    if (request.method !== "POST" || request.headers.origin !== ORIGIN)
      return sendJson(403, { error: "Запрос не из панели" });
    try {
      const body = await readJson(request);
      const task =
        path === "/feed"
          ? loadFeed
          : path === "/remove"
            ? () => removePost(String(body.id), body.everywhere === true)
            : null;
      if (!task) return sendJson(404, { error: "Не найдено" });
      const result = queue.then<unknown>(task);
      queue = result.catch(() => {});
      sendJson(200, await result);
    } catch (error) {
      sendJson(500, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  server.on("error", (error: NodeJS.ErrnoException) => {
    console.error(
      error.code === "EADDRINUSE"
        ? `Порт ${PORT} занят: возможно, панель уже запущена`
        : error.message,
    );
    process.exit(1);
  });
  server.listen(PORT, "127.0.0.1", () => {
    console.log(
      `Панель: ${ORIGIN}\nНода: ${nodePort}${nodePort === LIVE_PORT ? " (живая сеть)" : ""}\nОстановить: Ctrl+C`,
    );
  });
  return server;
}

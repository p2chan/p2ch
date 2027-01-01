import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { ed25519 } from "@noble/curves/ed25519.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import type { Moderation } from "./src/proto.ts";

const KEY_FILE = join(homedir(), ".config", "p2ch", "moderator.key");
const PUBLIC_FILE = join(import.meta.dirname, "src", "moderator.json");
const MAX_REMOVED = 4096;
const NODE_PORT = process.env.WS_API_PORT || "7509";
const USAGE = `npm run mod -- init
npm run mod -- create
npm run mod -- panel
npm run mod -- rm b <номер треда>
npm run mod -- rm b/<номер треда> <номер ответа>
npm run mod -- cutoff b <дата, например 2027-01-31>
npm run mod -- carry`;

const [command, target, value] = process.argv.slice(2);

if (command === "init") {
  if (!existsSync(KEY_FILE)) {
    mkdirSync(dirname(KEY_FILE), { recursive: true });
    writeFileSync(KEY_FILE, bytesToHex(ed25519.utils.randomSecretKey()), {
      mode: 0o600,
      flag: "wx",
    });
  }
  const publicKey = bytesToHex(
    ed25519.getPublicKey(hexToBytes(readFileSync(KEY_FILE, "utf8").trim())),
  );
  if (
    existsSync(PUBLIC_FILE) &&
    JSON.parse(readFileSync(PUBLIC_FILE, "utf8")).publicKey !== publicKey
  ) {
    throw new Error(`Ключ в ${KEY_FILE} не подходит к этой борде`);
  }
  writeFileSync(PUBLIC_FILE, JSON.stringify({ publicKey }) + "\n");
  console.log(
    `Ключ модератора: ${KEY_FILE}\nСделайте копию: без него борду нельзя модерировать.`,
  );
  process.exit();
}

if (
  !["create", "panel", "carry"].includes(command) &&
  (!["rm", "cutoff"].includes(command) || !target || !value)
) {
  console.error(USAGE);
  process.exit(1);
}

const { BOARDS } = await import("./src/boards.ts");
const { ModerationCodec, Client, BoardCodec, Scope } =
  await import("./src/proto.ts");
const secretKey = hexToBytes(readFileSync(KEY_FILE, "utf8").trim());
const client = new Client(
  readFileSync(join(import.meta.dirname, "src", "contract.wasm")),
);
let connection: Promise<void> | null = null;

/** Делит одно подключение между командами модератора до разрыва связи. */
function connect() {
  connection ||= client.connect(
    new URL(`ws://127.0.0.1:${NODE_PORT}/v1/contract/command`),
    () => (connection = null),
  );
  return connection;
}

if (command === "create") {
  await connect();
  for (const { id } of BOARDS) {
    if (!(await client.load(id).catch(() => null)))
      await client.send(
        id,
        BoardCodec.encodeDelta(new Uint8Array(), []),
        false,
      );
    console.log(`/${id}/ — тредов: ${(await loadScope(id)).posts.length}`);
  }
  process.exit();
}

/** Загружает доску или тред и прерывает команду, если контракт отсутствует. */
async function loadScope(scope: string) {
  const board = await client.load(scope);
  if (!board) throw new Error(`Не удалось загрузить ${scope}`);
  return board;
}

/** Ищет пост по номеру из аргументов команды в пределах выбранного контракта. */
function findPost(
  posts: Awaited<ReturnType<typeof loadScope>>["posts"],
  no: string,
) {
  const post = posts.find((item) => item.no === Number(no));
  if (!post) throw new Error(`Пост ${no} не найден`);
  return post;
}

/** Подписывает новую версию правил и сверяет её номер после записи на ноду. */
async function moderate(
  scope: string,
  change: (current: Moderation) => Partial<Moderation>,
) {
  const { moderation, posts } = await loadScope(scope);
  const next = {
    ...moderation,
    ...change(moderation),
    version: moderation.version + 1n,
  };
  next.removed = [...new Set(next.removed)];
  if (next.removed.length > MAX_REMOVED)
    throw new Error("Список удалений полон: сначала сдвиньте cutoff");
  const envelope = ModerationCodec.encode(scope, next, (message) =>
    ed25519.sign(message, secretKey),
  );
  await client.send(scope, BoardCodec.encodeDelta(envelope, []), true);
  const after = await loadScope(scope);
  if (after.moderation.version !== next.version)
    throw new Error("Нода не приняла изменение");
  return `Постов было ${posts.length}, стало ${after.posts.length}.`;
}

if (command === "carry") {
  const { connectOld, readOld } = await import("./old.ts");
  await Promise.all([connect(), connectOld()]);
  const carry = async (scope: string) => {
    const { moderation: old, posts } = await readOld(scope);
    const { moderation } = await loadScope(scope);
    const removed = old.removed.filter(
      (hash) => !moderation.removed.includes(hash),
    );
    if (removed.length || old.cutoff > moderation.cutoff) {
      const cutoff =
        old.cutoff > moderation.cutoff ? old.cutoff : moderation.cutoff;
      await moderate(scope, (current) => ({
        cutoff,
        removed: [...current.removed, ...removed],
      }));
      console.log(`${scope}: перенесено удалений ${removed.length}`);
    }
    return posts;
  };
  for (const { id } of BOARDS)
    for (const op of await carry(id)) await carry(Scope.thread(id, op.id));
  console.log("Готово.");
  process.exit();
}

if (command === "panel") {
  const { startPanel } =
    await import("./src/features/moderation/panel.server.ts");
  startPanel({
    nodePort: NODE_PORT,
    seenFile: join(dirname(KEY_FILE), "seen.json"),
    connect,
    load: (scope) => client.load(scope),
    moderate,
  });
} else {
  await connect();
  const [boardName, threadNo] = target.split("/");
  const scope = threadNo
    ? Scope.thread(
        boardName,
        findPost((await loadScope(boardName)).posts, threadNo).id,
      )
    : boardName;
  let result: string;
  if (command === "rm") {
    const post = findPost((await loadScope(scope)).posts, value);
    result = await moderate(scope, ({ removed }) => ({
      removed: [...removed, ...ModerationCodec.banHashes(post)],
    }));
  } else {
    const time = Date.parse(value);
    if (Number.isNaN(time)) throw new Error("Не понимаю дату");
    result = await moderate(scope, () => ({ cutoff: BigInt(time) }));
  }
  console.log(`Готово. ${result}`);
  process.exit();
}

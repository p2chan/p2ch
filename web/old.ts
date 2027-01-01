import { concatBytes, hexToBytes } from "@noble/hashes/utils.js";
import { Client, BoardCodec, NO_LIKE } from "./src/proto.ts";

const OLD_CODE_HASH =
  "b7e3d56e6b575809dbb2c373064949e187f0485ec6516242f2c3eb53ea636cd2";
const LIVE_PORT = "7509";
const ATTEMPTS = 3;

const client = new Client(new Uint8Array(), hexToBytes(OLD_CODE_HASH));

/** Открывает соединение с живой нодой для чтения предыдущей версии контракта. */
export function connectOld() {
  return client.connect(
    new URL(`ws://127.0.0.1:${LIVE_PORT}/v1/contract/command`),
    () => {
      console.error("Живая нода отключилась");
      process.exit(1);
    },
  );
}

/** Приводит старые записи к текущему формату, добавляя пустое поле домайнинга. */
export async function readOld(scope: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      const state = await client.read(scope);
      if (!state) throw new Error("не найдено на старом адресе");
      const [moderation, ...posts] = BoardCodec.splitChunks(state);
      return BoardCodec.decodeBoard(
        scope,
        BoardCodec.encodeDelta(
          moderation,
          posts.map((post) => concatBytes(NO_LIKE, post)),
        ),
      );
    } catch (error) {
      if (attempt === ATTEMPTS) throw error;
    }
  }
}

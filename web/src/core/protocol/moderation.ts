import { blake3 } from "@noble/hashes/blake3.js";
import {
  bytesToHex,
  concatBytes,
  hexToBytes,
  utf8ToBytes,
} from "@noble/hashes/utils.js";
import {
  MIN_BANNED_TEXT,
  MOD_HEADER,
  type Moderation,
  type Post,
} from "./model.ts";
import { Scope } from "./scope.ts";

/** Читает правила контракта и формирует подписанные обновления модерации. */
export class ModerationCodec {
  /** Извлекает версию, порог времени и список удалений из блока после подписи. */
  public static decode(envelope: Uint8Array): Moderation {
    const view = new DataView(
      envelope.buffer,
      envelope.byteOffset,
      envelope.length,
    );
    const removed: string[] = [];
    for (let at = MOD_HEADER; at < envelope.length; at += 32)
      removed.push(bytesToHex(envelope.subarray(at, at + 32)));
    return {
      version: view.getBigUint64(64, true),
      cutoff: view.getBigUint64(72, true),
      removed,
    };
  }

  /** Передаёт на подпись правила с привязкой к контракту и помещает подпись перед данными. */
  public static encode(
    scope: string,
    moderation: Moderation,
    sign: (message: Uint8Array) => Uint8Array,
  ) {
    const head = new Uint8Array(16);
    const view = new DataView(head.buffer);
    view.setBigUint64(0, moderation.version, true);
    view.setBigUint64(8, moderation.cutoff, true);
    const body = concatBytes(head, ...moderation.removed.map(hexToBytes));
    return concatBytes(
      sign(
        concatBytes(
          utf8ToBytes("p2ch:mod2:"),
          blake3(Scope.params(scope)),
          body,
        ),
      ),
      body,
    );
  }

  /** Собирает идентификатор поста, хеши изображений и хеш текста достаточной длины. */
  public static banHashes(post: Post) {
    const text =
      post.text.length < MIN_BANNED_TEXT ? [] : [utf8ToBytes(post.text)];
    return [
      post.id,
      ...[...text, ...post.images].map((bytes) => bytesToHex(blake3(bytes))),
    ];
  }
}

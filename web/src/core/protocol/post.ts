import { blake3 } from "@noble/hashes/blake3.js";
import { bytesToHex, concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import {
  MAX_SUBJECT,
  MAX_TEXT,
  MAX_IMAGE_POSTS,
  MAX_TEXT_POSTS,
  NO_LIKE,
  POW_BITS,
  type Board,
  type Draft,
} from "./model.ts";
import { BoardCodec } from "./board.ts";
import { Scope } from "./scope.ts";

/** Формирует двоичную запись публикации с учётом состояния выбранного контракта. */
export class PostBuilder {
  /** Проверяет длины полей в UTF-8 и готовит идентификатор и байты поста для отправки. */
  public static async mine(scope: string, draft: Draft, current: Board) {
    const subject = utf8ToBytes(draft.subject);
    const text = utf8ToBytes(draft.text);
    if (subject.length > MAX_SUBJECT) throw new Error("Слишком длинная тема");
    if (text.length > MAX_TEXT) throw new Error("Слишком длинный текст");
    const head = new Uint8Array(10);
    new DataView(head.buffer).setBigUint64(0, BigInt(Date.now()), true);
    head[8] = draft.sage ? 1 : 0;
    head[9] = subject.length;
    const textLength = new Uint8Array(2);
    new DataView(textLength.buffer).setUint16(0, text.length, true);
    const body = concatBytes(
      head,
      subject,
      textLength,
      text,
      ...draft.images.map(BoardCodec.chunk),
    );

    const hasImages = draft.images.length > 0;
    const rivals = current.posts
      .filter((post) => post.images.length > 0 === hasImages)
      .map((post) => post.rank);
    const weakest =
      rivals.length < (hasImages ? MAX_IMAGE_POSTS : MAX_TEXT_POSTS)
        ? ""
        : rivals.sort().at(-1)!;
    const input = concatBytes(
      blake3(Scope.params(scope)),
      blake3(body),
      new Uint8Array(8),
    );
    const view = new DataView(input.buffer);
    for (let nonce = 0; ; nonce++) {
      view.setUint32(64, nonce, true);
      const hash = blake3(input);
      if (
        ((hash[0] << 24) | (hash[1] << 16) | (hash[2] << 8) | hash[3]) >>>
          (32 - POW_BITS) ===
        0
      ) {
        const id = bytesToHex(hash);
        if (!weakest || id < weakest)
          return { id, bytes: concatBytes(NO_LIKE, input.subarray(64), body) };
      }
      if (nonce % 4096 === 4095)
        await new Promise((resolve) => setTimeout(resolve));
    }
  }
}

import { blake3 } from "@noble/hashes/blake3.js";
import { bytesToHex, concatBytes } from "@noble/hashes/utils.js";
import { EMPTY_BOARD, POW_BITS, type Board, type Post } from "./model.ts";
import { Scope } from "./scope.ts";
import { ModerationCodec } from "./moderation.ts";

/** Преобразует двоичный формат контракта в данные доски и собирает дельты для записи. */
export class BoardCodec {
  /** Добавляет перед блоком четырёхбайтовую длину в порядке little-endian. */
  public static chunk(bytes: Uint8Array) {
    const out = new Uint8Array(4 + bytes.length);
    new DataView(out.buffer).setUint32(0, bytes.length, true);
    out.set(bytes, 4);
    return out;
  }

  /** Записывает блок модерации первым, даже если он пуст, затем добавляет блоки постов. */
  public static encodeDelta(moderation: Uint8Array, posts: Uint8Array[]) {
    return concatBytes(this.chunk(moderation), ...posts.map(this.chunk));
  }

  /** Возвращает представления блоков в исходном буфере без копирования данных. */
  public static splitChunks(bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const chunks: Uint8Array[] = [];
    for (let at = 0; at < bytes.length;) {
      const end = at + 4 + view.getUint32(at, true);
      chunks.push(bytes.subarray(at + 4, end));
      at = end;
    }
    return chunks;
  }

  /** Выражает ранг поста в единицах базовой сложности контракта. */
  public static rankPower(rank: Uint8Array) {
    return (
      2 ** (64 - POW_BITS) /
      Number(new DataView(rank.buffer, rank.byteOffset).getBigUint64(0))
    );
  }

  /** Разбирает поля записи и сохраняет исходные байты поста отдельно от результата домайнинга. */
  private static decodePost(paramsHash: Uint8Array, entry: Uint8Array): Post {
    const like = entry.subarray(0, 8);
    const bytes = entry.subarray(8);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const id = blake3(
      concatBytes(paramsHash, blake3(bytes.subarray(8)), bytes.subarray(0, 8)),
    );
    const isLiked = like.some(Boolean);
    const rank = isLiked ? blake3(concatBytes(id, like)) : id;
    const subjectEnd = 18 + bytes[17];
    const textEnd = subjectEnd + 2 + view.getUint16(subjectEnd, true);
    const decoder = new TextDecoder();
    return {
      id: bytesToHex(id),
      no: new DataView(id.buffer, id.byteOffset).getUint32(28, true),
      time: Number(view.getBigUint64(8, true)),
      sage: bytes[16] === 1,
      subject: decoder.decode(bytes.subarray(18, subjectEnd)),
      text: decoder.decode(bytes.subarray(subjectEnd + 2, textEnd)),
      images: this.splitChunks(bytes.subarray(textEnd)),
      rank: bytesToHex(rank),
      power: this.rankPower(rank),
      isLiked,
      raw: bytes,
    };
  }

  /** Разбирает правила модерации и упорядочивает посты по времени, затем по номеру. */
  public static decodeBoard(scope: string, state: Uint8Array): Board {
    const [envelope, ...posts] = this.splitChunks(state);
    const paramsHash = blake3(Scope.params(scope));
    return {
      moderation: envelope?.length
        ? ModerationCodec.decode(envelope)
        : EMPTY_BOARD.moderation,
      posts: posts
        .map((post) => this.decodePost(paramsHash, post))
        .sort((a, b) => a.time - b.time || a.no - b.no),
    };
  }
}

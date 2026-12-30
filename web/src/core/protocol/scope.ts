import { concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import moderator from "../../moderator.json" with { type: "json" };

/** Определяет адресуемую область данных доски или треда в Freenet. */
export class Scope {
  /** Связывает адрес треда с доской и полным идентификатором первого поста. */
  public static thread(board: string, opId: string) {
    return `${board}/${opId}`;
  }

  /** Объединяет открытый ключ модератора и адрес области в параметрах контракта. */
  public static params(scope: string) {
    return concatBytes(hexToBytes(moderator.publicKey), utf8ToBytes(scope));
  }
}

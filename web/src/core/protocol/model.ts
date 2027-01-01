export const MAX_TEXT_POSTS = 400;
export const MAX_IMAGE_POSTS = 100;
export const MAX_IMAGES = 4;
export const MAX_IMAGE_BYTES = 200 * 1024;
export const MAX_TEXT = 8000;
export const MAX_SUBJECT = 200;
export const POW_BITS = 18;
export const MOD_HEADER = 80;
export const NO_LIKE = new Uint8Array(8);
export const MIN_BANNED_TEXT = 30;

/** Содержимое публикации после сжатия изображений, до расчёта идентификатора. */
export interface Draft {
  subject: string;
  text: string;
  sage: boolean;
  images: Uint8Array[];
}

/** Запись контракта с номером для цитирования, рангом и байтами для повторной отправки. */
export interface Post extends Draft {
  id: string;
  no: number;
  time: number;
  rank: string;
  power: number;
  isLiked: boolean;
  raw: Uint8Array;
}

/** Версия правил, нижняя граница времени публикации и список запрещённых хешей. */
export interface Moderation {
  version: bigint;
  cutoff: bigint;
  removed: string[];
}

/** Состояние одного контракта доски или треда вместе с его правилами модерации. */
export interface Board {
  moderation: Moderation;
  posts: Post[];
}

export const EMPTY_BOARD: Board = {
  moderation: { version: 0n, cutoff: 0n, removed: [] },
  posts: [],
};

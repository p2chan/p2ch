import { blake3 } from "@noble/hashes/blake3.js";
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import {
  ContractContainer,
  ContractKey,
  ContractType,
  DeltaUpdate,
  FreenetWsApi,
  GetRequest,
  PutRequest,
  SubscribeRequest,
  UpdateData,
  UpdateDataType,
  UpdateRequest,
  WasmContractV1,
} from "@freenetorg/freenet-stdlib";
import { RelatedContractsT } from "@freenetorg/freenet-stdlib/client-request";
import { ContractCodeT } from "@freenetorg/freenet-stdlib/common";
import moderator from "./moderator.json" with { type: "json" };

export const MAX_TEXT_POSTS = 400;
export const MAX_IMAGE_POSTS = 100;
export const MAX_IMAGES = 4;
export const MAX_IMAGE_BYTES = 200 * 1024;
export const MAX_TEXT = 8000;
export const MAX_SUBJECT = 200;
const POW_BITS = 18;
const MOD_HEADER = 80;
export const NO_LIKE = new Uint8Array(8);
const MIN_BANNED_TEXT = 30;

export interface Draft {
  subject: string;
  text: string;
  sage: boolean;
  images: Uint8Array[];
}

export interface Post extends Draft {
  id: string;
  no: number;
  time: number;
  rank: string;
  power: number;
  isLiked: boolean;
  raw: Uint8Array;
}

export interface Moderation {
  version: bigint;
  cutoff: bigint;
  removed: string[];
}

export interface Board {
  moderation: Moderation;
  posts: Post[];
}

const EMPTY_BOARD: Board = { moderation: { version: 0n, cutoff: 0n, removed: [] }, posts: [] };

export function threadScope(board: string, opId: string) {
  return `${board}/${opId}`;
}

export function scopeParams(scope: string) {
  return concatBytes(hexToBytes(moderator.publicKey), utf8ToBytes(scope));
}

function chunk(bytes: Uint8Array) {
  const out = new Uint8Array(4 + bytes.length);
  new DataView(out.buffer).setUint32(0, bytes.length, true);
  out.set(bytes, 4);
  return out;
}

export function encodeDelta(moderation: Uint8Array, posts: Uint8Array[]) {
  return concatBytes(chunk(moderation), ...posts.map(chunk));
}

export function splitChunks(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const chunks: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; ) {
    const end = at + 4 + view.getUint32(at, true);
    chunks.push(bytes.subarray(at + 4, end));
    at = end;
  }
  return chunks;
}

export function rankPower(rank: Uint8Array) {
  return 2 ** (64 - POW_BITS) / Number(new DataView(rank.buffer, rank.byteOffset).getBigUint64(0));
}

function decodePost(paramsHash: Uint8Array, entry: Uint8Array): Post {
  const like = entry.subarray(0, 8);
  const bytes = entry.subarray(8);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const id = blake3(concatBytes(paramsHash, blake3(bytes.subarray(8)), bytes.subarray(0, 8)));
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
    images: splitChunks(bytes.subarray(textEnd)),
    rank: bytesToHex(rank),
    power: rankPower(rank),
    isLiked,
    raw: bytes,
  };
}

export function decodeBoard(scope: string, state: Uint8Array): Board {
  const [envelope, ...posts] = splitChunks(state);
  const paramsHash = blake3(scopeParams(scope));
  return {
    moderation: envelope?.length ? decodeModeration(envelope) : EMPTY_BOARD.moderation,
    posts: posts.map((post) => decodePost(paramsHash, post)).sort((a, b) => a.time - b.time || a.no - b.no),
  };
}

function decodeModeration(envelope: Uint8Array): Moderation {
  const view = new DataView(envelope.buffer, envelope.byteOffset, envelope.length);
  const removed: string[] = [];
  for (let at = MOD_HEADER; at < envelope.length; at += 32) removed.push(bytesToHex(envelope.subarray(at, at + 32)));
  return { version: view.getBigUint64(64, true), cutoff: view.getBigUint64(72, true), removed };
}

export function encodeModeration(scope: string, moderation: Moderation, sign: (message: Uint8Array) => Uint8Array) {
  const head = new Uint8Array(16);
  const view = new DataView(head.buffer);
  view.setBigUint64(0, moderation.version, true);
  view.setBigUint64(8, moderation.cutoff, true);
  const body = concatBytes(head, ...moderation.removed.map(hexToBytes));
  return concatBytes(sign(concatBytes(utf8ToBytes("p2ch:mod2:"), blake3(scopeParams(scope)), body)), body);
}

export function banHashes(post: Post) {
  const text = post.text.length < MIN_BANNED_TEXT ? [] : [utf8ToBytes(post.text)];
  return [post.id, ...[...text, ...post.images].map((bytes) => bytesToHex(blake3(bytes)))];
}

export async function minePost(scope: string, draft: Draft, current: Board) {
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
  const body = concatBytes(head, subject, textLength, text, ...draft.images.map(chunk));

  const hasImages = draft.images.length > 0;
  const rivals = current.posts.filter((post) => post.images.length > 0 === hasImages).map((post) => post.rank);
  const weakest = rivals.length < (hasImages ? MAX_IMAGE_POSTS : MAX_TEXT_POSTS) ? "" : rivals.sort().at(-1)!;
  const input = concatBytes(blake3(scopeParams(scope)), blake3(body), new Uint8Array(8));
  const view = new DataView(input.buffer);
  for (let nonce = 0; ; nonce++) {
    view.setUint32(64, nonce, true);
    const hash = blake3(input);
    if (((hash[0] << 24) | (hash[1] << 16) | (hash[2] << 8) | hash[3]) >>> (32 - POW_BITS) === 0) {
      const id = bytesToHex(hash);
      if (!weakest || id < weakest) return { id, bytes: concatBytes(NO_LIKE, input.subarray(64), body) };
    }
    if (nonce % 4096 === 4095) await new Promise((resolve) => setTimeout(resolve));
  }
}

export class Client {
  private api!: FreenetWsApi;
  private codeHash: Uint8Array;
  private listeners = new Map<string, () => void>();
  private wasm: Uint8Array;

  constructor(wasm: Uint8Array, codeHash: Uint8Array = blake3(wasm)) {
    this.wasm = wasm;
    this.codeHash = codeHash;
  }

  connect(url: URL, onClose: () => void) {
    return new Promise<void>((resolve, reject) => {
      this.api = new FreenetWsApi(
        url,
        {
          onOpen: resolve,
          onClose: () => {
            reject(new Error("Нода Freenet не отвечает"));
            onClose();
          },
          onContractUpdateNotification: ({ key }) => this.listeners.get(key.encode())?.(),
          onContractPut: () => {},
          onContractGet: () => {},
          onContractUpdate: () => {},
          onContractNotFound: () => {},
          onDelegateResponse: () => {},
          onErr: (error) => console.warn("[freenet]", error.cause),
        },
        "",
      );
    });
  }

  private key(scope: string) {
    return new ContractKey(blake3(concatBytes(this.codeHash, scopeParams(scope))), this.codeHash);
  }

  async read(scope: string) {
    try {
      const { state } = await this.api.get(new GetRequest(this.key(scope), false));
      return Uint8Array.from(state);
    } catch (error) {
      if (/missing contract|contract not found/i.test(String(error))) return null;
      console.warn("[p2ch]", scope, error);
      throw new Error("Нода Freenet не ответила. Попробуйте ещё раз.");
    }
  }

  async load(scope: string): Promise<Board | null> {
    const state = await this.read(scope);
    return state && decodeBoard(scope, state);
  }

  async subscribe(scope: string, onChange: () => void) {
    const key = this.key(scope);
    this.listeners.set(key.encode(), onChange);
    await this.api.subscribe(new SubscribeRequest(key, []));
  }

  unsubscribeAll() {
    this.listeners.clear();
  }

  async send(scope: string, delta: Uint8Array, exists: boolean) {
    const key = this.key(scope);
    const bytes = Array.from(delta);
    if (exists) {
      await this.api.update(new UpdateRequest(key, new UpdateData(UpdateDataType.DeltaUpdate, new DeltaUpdate(bytes))));
      return;
    }
    const code = new ContractCodeT(Array.from(this.wasm), Array.from(this.codeHash));
    const contract = new WasmContractV1(code, Array.from(scopeParams(scope)), key);
    await this.api.put(new PutRequest(new ContractContainer(ContractType.WasmContractV1, contract), bytes, new RelatedContractsT()));
  }

  async like(scope: string, post: Post, like: Uint8Array) {
    await this.send(scope, encodeDelta(new Uint8Array(), [concatBytes(like, post.raw)]), true);
    const liked = (await this.load(scope))?.posts.find((item) => item.id === post.id);
    if (!liked) throw new Error("Пост уже вытеснили или удалили");
    return liked;
  }

  async post(scope: string, draft: Draft) {
    const current = await this.load(scope);
    const { id, bytes } = await minePost(scope, draft, current || EMPTY_BOARD);
    await this.send(scope, encodeDelta(new Uint8Array(), [bytes]), !!current);
    const board = await this.load(scope);
    const post = board?.posts.find((item) => item.id === id);
    if (!post) throw new Error("Пост не принят: тред переполнен либо модератор удалил такой же текст или картинку");
    return post;
  }
}

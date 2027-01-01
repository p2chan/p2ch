import { blake3 } from "@noble/hashes/blake3.js";
import { concatBytes } from "@noble/hashes/utils.js";
import {
  DisconnectRequest,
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
import {
  EMPTY_BOARD,
  type Board,
  type Post,
  type Draft,
} from "../protocol/model.ts";
import { Scope } from "../protocol/scope.ts";
import { BoardCodec } from "../protocol/board.ts";
import { PostBuilder } from "../protocol/post.ts";

/** Читает контракты досок и тредов, публикует изменения и принимает уведомления Freenet. */
export class Client {
  private api!: FreenetWsApi;
  private readonly codeHash: Uint8Array;
  private readonly listeners = new Map<string, () => void>();
  private readonly wasm: Uint8Array;

  /** Использует хеш переданного WASM или явно заданный хеш при чтении старых контрактов. */
  public constructor(wasm: Uint8Array, codeHash: Uint8Array = blake3(wasm)) {
    this.wasm = wasm;
    this.codeHash = codeHash;
  }

  /** Открывает WebSocket и направляет уведомления обработчику соответствующего контракта. */
  public connect(url: URL, onClose: () => void) {
    return new Promise<void>((resolve, reject) => {
      this.api = new FreenetWsApi(
        url,
        {
          onOpen: resolve,
          onClose: () => {
            reject(new Error("Нода Freenet не отвечает"));
            onClose();
          },
          onContractUpdateNotification: ({ key }) =>
            this.listeners.get(key.encode())?.(),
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

  /** Очищает локальные обработчики и запрашивает отключение от ноды. */
  public destroy() {
    this.unsubscribeAll();
    if (this.api)
      void this.api.disconnect(new DisconnectRequest()).catch(() => {});
  }

  /** Вычисляет адрес контракта из хеша кода и параметров доски или треда. */
  private key(scope: string) {
    return new ContractKey(
      blake3(concatBytes(this.codeHash, Scope.params(scope))),
      this.codeHash,
    );
  }

  /** Возвращает байты состояния или null при отсутствии контракта. Ошибки связи передаёт вызывающему коду. */
  public async read(scope: string) {
    try {
      const { state } = await this.api.get(
        new GetRequest(this.key(scope), false),
      );
      return Uint8Array.from(state);
    } catch (error) {
      if (/missing contract|contract not found/i.test(String(error)))
        return null;
      console.warn("[p2ch]", scope, error);
      throw new Error("Нода Freenet не ответила. Попробуйте ещё раз.");
    }
  }

  /** Декодирует состояние выбранной доски или треда, сохраняя null для отсутствующего контракта. */
  public async load(scope: string): Promise<Board | null> {
    const state = await this.read(scope);
    return state && BoardCodec.decodeBoard(scope, state);
  }

  /** Назначает единственный обработчик для адреса и запрашивает уведомления у ноды. */
  public async subscribe(scope: string, onChange: () => void) {
    const key = this.key(scope);
    this.listeners.set(key.encode(), onChange);
    await this.api.subscribe(new SubscribeRequest(key, []));
  }

  /** Очищает локальные обработчики, сохраняя соединение с нодой. */
  public unsubscribeAll() {
    this.listeners.clear();
  }

  /** Обновляет существующий контракт дельтой или публикует новый вместе с кодом WASM. */
  public async send(scope: string, delta: Uint8Array, exists: boolean) {
    const key = this.key(scope);
    const bytes = Array.from(delta);
    if (exists) {
      await this.api.update(
        new UpdateRequest(
          key,
          new UpdateData(UpdateDataType.DeltaUpdate, new DeltaUpdate(bytes)),
        ),
      );
      return;
    }
    const code = new ContractCodeT(
      Array.from(this.wasm),
      Array.from(this.codeHash),
    );
    const contract = new WasmContractV1(
      code,
      Array.from(Scope.params(scope)),
      key,
    );
    await this.api.put(
      new PutRequest(
        new ContractContainer(ContractType.WasmContractV1, contract),
        bytes,
        new RelatedContractsT(),
      ),
    );
  }

  /** Отправляет результат домайнинга с исходными байтами поста и перечитывает его актуальный ранг. */
  public async like(scope: string, post: Post, like: Uint8Array) {
    await this.send(
      scope,
      BoardCodec.encodeDelta(new Uint8Array(), [concatBytes(like, post.raw)]),
      true,
    );
    const liked = (await this.load(scope))?.posts.find(
      (item) => item.id === post.id,
    );
    if (!liked) throw new Error("Пост уже вытеснили или удалили");
    return liked;
  }

  /** Подготавливает и отправляет пост, затем проверяет его наличие в состоянии контракта. */
  public async post(scope: string, draft: Draft) {
    const current = await this.load(scope);
    const { id, bytes } = await PostBuilder.mine(
      scope,
      draft,
      current || EMPTY_BOARD,
    );
    await this.send(
      scope,
      BoardCodec.encodeDelta(new Uint8Array(), [bytes]),
      !!current,
    );
    const board = await this.load(scope);
    const post = board?.posts.find((item) => item.id === id);
    if (!post)
      throw new Error(
        "Пост не принят: тред переполнен либо модератор удалил такой же текст или картинку",
      );
    return post;
  }
}

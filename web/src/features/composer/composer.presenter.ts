import { BoardCodec, Scope, type Client, type Post } from "../../proto.ts";
import { errorText } from "../../shared/utils/error.ts";
import type { ComposerView } from "./composer.view.ts";

/** Зависимости отправки поста, включая снимок формы и обработчик подтверждённой публикации. */
interface ComposePorts {
  client: Pick<Client, "load" | "send" | "post">;
  view: Pick<ComposerView, "snapshot" | "clear">;
  /** Кодирует выбранные файлы в пределах общего лимита вложений поста. */
  compress(files: File[]): Promise<Uint8Array[]>;
  /** Показывает текущий этап подготовки публикации. */
  status(message: string): void;
  /** Регистрирует собственный пост и включает слежку за его тредом. */
  posted(board: string, op: Post, post: Post): void;
}

/** Координирует отправку ответов и создание тредов на основе снимка редактора. */
export class ComposerPresenter {
  private readonly ports: ComposePorts;

  /** Связывает редактор с подготовкой вложений и клиентом публикации. */
  public constructor(ports: ComposePorts) {
    this.ports = ports;
  }

  /** Возвращает номер треда для перехода или ноль для доски. Очищает черновик только после подтверждения поста. */
  public async submit(board: string, threadNo: number) {
    const { client, view, compress, status, posted } = this.ports;
    const { key, text, files, subject, sage, gotoThread } = view.snapshot();
    if (files.length) status("Сжимаю картинки…");
    const images = await compress(files);
    if (!text && !images.length)
      throw new Error("Напишите что-нибудь или приложите картинку");
    let op: Post | undefined;
    if (threadNo) {
      op = (await client.load(board))?.posts.find(
        (post) => post.no === threadNo,
      );
      if (!op) throw new Error("Тред не найден");
    }
    status("Считаю proof-of-work…");
    const scope = op ? Scope.thread(board, op.id) : board;
    const post = await client.post(scope, {
      subject,
      text,
      sage: !!op && sage,
      images,
    });
    posted(board, op ?? post, post);
    view.clear(key);
    if (!op) {
      try {
        await client.send(
          Scope.thread(board, post.id),
          BoardCodec.encodeDelta(new Uint8Array(), []),
          false,
        );
      } catch (error) {
        throw new Error(
          `Тред #${post.no} уже создан. Ошибка загрузки ответов: ${errorText(error)}`,
        );
      }
    }
    return gotoThread ? threadNo || post.no : 0;
  }
}

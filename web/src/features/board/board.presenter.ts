import { Scope, type Client, type Post } from "../../proto.ts";
import type { BoardModel, BoardPage } from "./board.model.ts";

const PARALLEL_LOADS = 6;
const SLOW_LOAD = 3000;

/** Данные и действия приложения, необходимые для загрузки доски и её тредов. */
export interface BoardPorts {
  client: Pick<Client, "load" | "subscribe">;
  model: BoardModel;
  /** Запрашивает обновление активной страницы после уведомления ноды. */
  refresh(): Promise<void>;
  /** Передаёт сообщение загрузки или ошибку в общую строку состояния. */
  status(message: string, error?: boolean): void;
  /** Сообщает, занята ли строка состояния отправкой поста или восстановлением связи. */
  busy(): boolean;
  /** Восстанавливает прокрутку после отрисовки публикаций. */
  rendered(): void;
}

/** Минимальный интерфейс каталога для показа промежуточной и полной загрузки. */
interface BoardDisplay {
  /** Выводит страницу с теми ответами, которые уже поступили от ноды. */
  render(page: BoardPage): void;
}

/** Показывает каталог по мере загрузки ответов и отбрасывает результаты устаревшего перехода. */
export class BoardPresenter {
  private readonly ports: BoardPorts;
  private readonly view: BoardDisplay;

  /** Связывает источник данных с представлением страницы доски. */
  public constructor(ports: BoardPorts, view: BoardDisplay) {
    this.ports = ports;
    this.view = view;
  }

  /** Загружает начальные посты, подписывается на доску и дозагружает ответы с ограниченным параллелизмом. */
  public async show(boardId: string, page: number, isCurrent: () => boolean) {
    const { client, model, status, busy, rendered, refresh } = this.ports;
    const board = await client.load(boardId);
    if (!isCurrent()) return;
    const render = (posts: Post[]) => {
      this.view.render(model.page(posts, page));
      rendered();
    };
    render(board?.posts ?? []);
    status(board?.posts.length ? "" : "Тредов пока нет. Создайте первый.");
    if (!board) return;
    await client.subscribe(boardId, refresh);
    if (!isCurrent()) return;
    const waiting = [...board.posts];
    let failed = 0;
    const loadNext = async () => {
      for (let op = waiting.pop(); op && isCurrent(); op = waiting.pop()) {
        try {
          const replies = await client.load(Scope.thread(boardId, op.id));
          if (isCurrent()) model.replies.set(op.id, replies?.posts ?? []);
        } catch {
          failed++;
        }
      }
    };
    const loading = Promise.all(
      Array.from({ length: PARALLEL_LOADS }, loadNext),
    ).then(() => true);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const slow = new Promise<boolean>((resolve) => {
      timer = setTimeout(resolve, SLOW_LOAD, false);
    });
    const isLoaded = await Promise.race([loading, slow]);
    clearTimeout(timer);
    if (!isCurrent()) return;
    render(board.posts);
    if (isLoaded && !failed) return;
    if (!isLoaded) {
      if (!busy()) status("Часть тредов ещё загружается…");
      await loading;
      if (!isCurrent()) return;
      render(board.posts);
    }
    if (!busy())
      status(
        failed
          ? `Не загрузились ответы: ${failed} из ${board.posts.length} тредов. Обновите страницу позже.`
          : "",
        !!failed,
      );
  }
}

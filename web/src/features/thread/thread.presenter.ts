import { Scope, type Post } from "../../proto.ts";
import type { BoardPorts } from "../board/board.presenter.ts";
import { findWeakPosts } from "../board/board.model.ts";
import type { ThreadView } from "./thread.view.ts";

/** Дополняет зависимости доски уведомлением о прочитанных ответах активного треда. */
interface ThreadPorts extends BoardPorts {
  /** Передаёт список ответов в слежку для обновления счётчика непрочитанных. */
  observed(board: string, op: Post, answers: Post[]): void;
}

/** Загружает первый пост и ответы из разных контрактов и следит за актуальностью маршрута. */
export class ThreadPresenter {
  private readonly ports: ThreadPorts;
  private readonly view: Pick<ThreadView, "render" | "clear">;

  /** Связывает источник данных треда с отрисовкой и очисткой ленты. */
  public constructor(
    ports: ThreadPorts,
    view: Pick<ThreadView, "render" | "clear">,
  ) {
    this.ports = ports;
    this.view = view;
  }

  /** Загружает тред и подписывается на ответы. При ошибке чтения ответов показывает кэш. */
  public async show(
    boardId: string,
    threadNo: number,
    isCurrent: () => boolean,
  ) {
    const { client, model, status, observed, refresh, rendered } = this.ports;
    const board = await client.load(boardId);
    if (!isCurrent()) return;
    const op = board?.posts.find((post) => post.no === threadNo);
    if (!board || !op) {
      this.view.clear();
      status("Тред не найден: он удалён или ещё не дошёл до вашей ноды.", true);
      return;
    }
    const render = (answers: Post[]) => {
      this.view.render(
        op,
        answers,
        findWeakPosts(board.posts).has(op.id),
        findWeakPosts(answers),
      );
      rendered();
    };
    const scope = Scope.thread(boardId, op.id);
    const thread = await client.load(scope).catch((error) => {
      if (isCurrent()) render(model.replies.get(op.id) ?? []);
      throw error;
    });
    if (!isCurrent()) return;
    const answers = thread?.posts ?? [];
    model.replies.set(op.id, answers);
    observed(boardId, op, answers);
    render(answers);
    status(answers.length ? "" : "Ответов пока нет.");
    if (thread) await client.subscribe(scope, refresh);
  }
}

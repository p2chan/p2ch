import { BOARDS } from "../boards.ts";
import { MAX_IMAGES, Scope, type Client } from "../proto.ts";
import { BoardModel } from "../features/board/board.model.ts";
import {
  BoardPresenter,
  type BoardPorts,
} from "../features/board/board.presenter.ts";
import { BoardView } from "../features/board/board.view.ts";
import { ThreadView } from "../features/thread/thread.view.ts";
import { ThreadPresenter } from "../features/thread/thread.presenter.ts";
import { NavigationView } from "../features/navigation/navigation.view.ts";
import { WatchListView } from "../features/watchlist/watchlist.view.ts";
import { WatchListPresenter } from "../features/watchlist/watchlist.presenter.ts";
import { ComposerView } from "../features/composer/composer.view.ts";
import { ComposerPresenter } from "../features/composer/composer.presenter.ts";
import { ImageCompressor } from "../features/composer/image.service.ts";
import { PostView } from "../features/post/post.view.ts";
import { Routes } from "../shared/router.ts";
import { errorText } from "../shared/utils/error.ts";
import { ShellView } from "./shell.view.ts";

/** Связывает экран доски, редактор и слежку с одним клиентом Freenet. */
export class Application {
  private readonly client: Client;
  private readonly shell = new ShellView();
  private readonly nav = new NavigationView();
  private readonly composer: ComposerView;
  private readonly posting: ComposerPresenter;
  private readonly watches: WatchListPresenter;
  private readonly posts: PostView;
  private readonly board: BoardPresenter;
  private readonly thread: ThreadPresenter;
  private visit = 0;
  private connected = false;
  private sending = false;
  private isAdult = false;
  private destroyed = false;
  private reconnect?: ReturnType<typeof setTimeout>;

  /** Передаёт модулям общий кэш ответов и обработчики публикации, слежки и навигации. */
  public constructor(client: Client) {
    this.client = client;
    const model = new BoardModel();
    const status = (message: string, error = false) =>
      this.shell.setStatus(message, error);
    const refresh = () => this.refresh();
    const watchView = new WatchListView();
    this.watches = new WatchListPresenter(
      {
        fetchThread: (scope) => client.load(scope),
        connected: () => this.connected && !this.sending,
        allowed: (id) =>
          BOARDS.some(
            (board) => board.id === id && (!board.adult || this.isAdult),
          ),
        refresh,
        inThread: () =>
          !!Routes.currentRoute().threadNo && !this.shell.form.hidden,
      },
      watchView,
    );
    this.composer = new ComposerView(this.shell.form, MAX_IMAGES, (message) =>
      status(message, true),
    );
    this.posting = new ComposerPresenter({
      client,
      status,
      view: this.composer,
      compress: (files) => ImageCompressor.compress(files),
      posted: (id, op, post) =>
        this.watches.posted(id, op, post, model.replies.get(op.id) ?? []),
    });
    this.posts = new PostView({
      replies: model.replies,
      decorate: (id, op, post, node, meta, answers) => {
        watchView.decorate(
          Scope.thread(id, op.id),
          this.watches.entry(id, op),
          op,
          post,
          node,
          meta,
          () => this.watches.toggleThread(id, op, answers),
        );
      },
      quote: (no) => {
        if (!this.sending) this.composer.quote(no);
      },
      like: (scope, post, like) => client.like(scope, post, like),
      refresh,
    });
    const ports: BoardPorts = {
      client,
      model,
      refresh,
      status,
      rendered: () => this.nav.rendered(),
      busy: () => !this.connected || this.sending,
    };
    this.board = new BoardPresenter(ports, new BoardView(this.posts));
    this.thread = new ThreadPresenter(
      {
        ...ports,
        observed: (id, op, answers) => this.watches.show(id, op, answers),
      },
      new ThreadView(this.posts),
    );
  }

  /** Подключает действия страницы, показывает текущий маршрут и начинает соединение с нодой. */
  public start() {
    this.shell.bind(
      () => this.submit(),
      () => {
        this.posts.reset();
        this.watches.leave();
        this.shell.clear();
        this.shell.setStatus("Загружаю…");
        void this.refresh();
      },
      () => {
        this.isAdult = true;
        void this.refresh();
      },
    );
    this.header();
    this.shell.busy(false, false);
    void this.connect();
  }

  /** Отменяет переподключение, игнорирует запоздалые ответы и освобождает ресурсы модулей. */
  public destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    ++this.visit;
    clearTimeout(this.reconnect);
    this.watches.destroy();
    this.composer.destroy();
    this.nav.destroy();
    this.posts.destroy();
    this.shell.destroy();
    this.client.destroy();
  }

  /** Синхронизирует заголовок, вкладку и черновик. Возвращает доступность доски или треда. */
  private header() {
    const { route, title } = this.shell.renderHeader(this.isAdult);
    this.watches.setTitle(title);
    this.nav.visit(route);
    this.composer.open(route);
    return !!route;
  }

  /** Блокирует повторную отправку и открывает результат, только если пользователь остался на странице. */
  private async submit() {
    if (this.sending || !this.connected || this.shell.form.hidden) return;
    const origin = location.hash;
    const { board, threadNo } = Routes.currentRoute();
    this.sending = true;
    this.shell.busy(this.connected, true);
    try {
      const no = await this.posting.submit(board.id, threadNo);
      if (this.destroyed || location.hash !== origin) return;
      const target = no ? Routes.threadHash(no) : Routes.boardHash();
      if (location.hash === target) await this.refresh();
      else location.hash = target;
    } catch (error) {
      if (!this.destroyed) this.shell.setStatus(errorText(error), true);
    } finally {
      this.sending = false;
      if (!this.destroyed) this.shell.busy(this.connected, false);
    }
  }

  /** Обновляет текущую страницу и помечает результаты предыдущей загрузки как устаревшие. */
  public async refresh() {
    if (this.destroyed) return;
    const current = ++this.visit;
    const { board, threadNo, page } = Routes.currentRoute();
    const isCurrent = () => current === this.visit;
    this.client.unsubscribeAll();
    if (!this.header() || !this.connected) {
      this.shell.setStatus("");
      return;
    }
    try {
      if (threadNo) await this.thread.show(board.id, threadNo, isCurrent);
      else await this.board.show(board.id, page, isCurrent);
    } catch (error) {
      if (isCurrent() && this.connected)
        this.shell.setStatus(errorText(error), true);
    }
  }

  /** Подключается к API текущего хоста и планирует повторную попытку при разрыве связи. */
  private async connect() {
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    try {
      await this.client.connect(
        new URL(`${protocol}//${location.host}/v1/contract/command`),
        () => {
          if (this.destroyed) return;
          this.connected = false;
          this.shell.busy(this.connected, this.sending);
          this.shell.setStatus(
            "Нет связи с нодой Freenet. Переподключаюсь, текст в форме сохранится…",
            true,
          );
          this.reconnect = setTimeout(() => this.connect(), 3000);
        },
      );
    } catch {
      return;
    }
    if (this.destroyed) return;
    this.connected = true;
    this.shell.busy(this.connected, this.sending);
    if (!this.sending) this.shell.setStatus("Загружаю…");
    await this.refresh();
  }
}

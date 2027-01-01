import type { Board, Post } from "../../proto.ts";
import { updateRead, type WatchEntry } from "./watchlist.model.ts";
import { loadEntries, storeEntry } from "./watchlist.service.ts";
import type { WatchListView } from "./watchlist.view.ts";

/** Операции списка слежки без доступа к разметке отдельных постов. */
type WatchDisplay = Omit<WatchListView, "decorate">;

/** Доступ к ответам, состоянию соединения и ограничениям текущего маршрута. */
interface WatchOptions {
  /** Получает ответы отслеживаемого треда по адресу его контракта. */
  fetchThread(scope: string): Promise<Board | null>;
  /** Перечитывает открытую страницу перед фоновым обходом подписок. */
  refresh(): Promise<void>;
  /** Проверяет, можно ли начать опрос с учётом подключения и отправки поста. */
  connected(): boolean;
  /** Учитывает ограничение 18+ при показе заголовка и загрузке треда. */
  allowed(board: string): boolean;
  /** Определяет, открыт ли доступный тред для периодического обновления. */
  inThread(): boolean;
}

const threadKey = (board: string, op: Post) => board + "/" + op.id;

/** Согласует фоновый опрос, собственные публикации и счётчики новых ответов. */
export class WatchListPresenter {
  private readonly options: WatchOptions;
  private readonly view: WatchDisplay;
  private readonly entries = loadEntries();
  private active = "";
  private timer?: ReturnType<typeof setInterval>;
  private polling = false;
  private destroyed = false;

  /** Подключает действия списка, восстанавливает подписки и запускает опрос с выбранным интервалом. */
  public constructor(options: WatchOptions, view: WatchDisplay) {
    this.options = options;
    this.view = view;
    this.view.bind({
      refresh: options.refresh,
      schedule: () => this.schedule(),
      read: () => {
        const entry = this.entries.get(this.active);
        if (!entry?.unread.length || !this.view.reading) return;
        entry.unread = [];
        this.save(this.active);
        this.draw();
      },
    });
    this.schedule();
    this.draw();
  }

  /** Останавливает таймер, отключает обработчики и игнорирует запоздалые ответы. */
  public destroy() {
    this.destroyed = true;
    clearInterval(this.timer);
    this.view.destroy();
  }

  /** Записывает состояние одного треда или удаляет его из хранилища и сообщает о сбое записи. */
  private save(key: string) {
    if (!storeEntry(key, this.entries.get(key))) this.view.warn();
  }

  /** Передаёт списку актуальные записи, правила видимости и действие отписки. */
  private draw() {
    if (!this.destroyed)
      this.view.draw(this.entries, this.options.allowed, (key, entry) =>
        this.toggle(key, entry),
      );
  }

  /** Берёт подпись треда из темы, текста или номера первого поста. */
  private itemFor(op: Post): WatchEntry {
    return {
      watch: false,
      no: op.no,
      label: (op.subject || op.text || "#" + op.no).slice(0, 64),
      mine: [],
      unread: [],
    };
  }

  /** Переключает слежку и сбрасывает непрочитанные, сохраняя отметки собственных постов. */
  private toggle(key: string, item: WatchEntry) {
    item.watch = !item.watch;
    item.unread = [];
    if (!item.watch && !item.mine.length) this.entries.delete(key);
    else this.entries.set(key, item);
    this.save(key);
    this.draw();
  }

  /** Пересчитывает непрочитанные с учётом фокуса страницы и сообщает о новых ответах. */
  private observe(key: string, posts: Post[]) {
    const item = this.entries.get(key);
    if (!item?.watch) return;
    const added = updateRead(
      item,
      posts,
      this.active === key && this.view.reading,
    );
    this.save(key);
    if (added) this.view.announce(item, added, key);
  }

  /** По очереди проверяет доступные треды и исключает пересечение двух обходов. */
  public async poll() {
    if (this.destroyed || this.polling || !this.options.connected()) return;
    this.polling = true;
    try {
      if (this.options.inThread()) await this.options.refresh();
      for (const [key, item] of this.entries) {
        if (this.destroyed || !this.view.seconds) break;
        if (
          !item.watch ||
          key === this.active ||
          !this.options.allowed(key.split("/")[0])
        )
          continue;
        try {
          const thread = await this.options.fetchThread(key);
          if (!this.destroyed && thread && key !== this.active)
            this.observe(key, thread.posts);
        } catch {
          /* Keep the last known state while offline. */
        }
      }
      this.draw();
    } finally {
      this.polling = false;
    }
  }

  /** Заменяет таймер опроса или отключает его при нулевом интервале. */
  private schedule() {
    clearInterval(this.timer);
    const seconds = this.view.seconds;
    if (seconds) this.timer = setInterval(() => this.poll(), seconds * 1000);
  }

  /** Обновляет заголовок страницы с учётом общего числа непрочитанных. */
  public setTitle(value: string) {
    this.view.setTitle(value);
    this.draw();
  }

  /** Сбрасывает активный тред при смене маршрута, сохраняя подписку. */
  public leave() {
    this.active = "";
  }

  /** Назначает открытый тред активным и учитывает загруженные ответы в счётчике. */
  public show(board: string, op: Post, posts: Post[]) {
    this.active = threadKey(board, op);
    this.observe(this.active, posts);
    this.draw();
  }

  /** Запоминает номер подтверждённой публикации и включает слежку за тредом. */
  public posted(board: string, op: Post, post: Post, answers: Post[]) {
    const key = threadKey(board, op);
    const item = this.entries.get(key) || this.itemFor(op);
    item.watch = true;
    if (!item.mine.includes(post.no)) item.mine.push(post.no);
    item.seen ??= answers.map((p) => p.id);
    this.entries.set(key, item);
    this.save(key);
    this.draw();
  }

  /** Возвращает сохранённые отметки для треда по доске и первому посту. */
  public entry(board: string, op: Post) {
    return this.entries.get(threadKey(board, op));
  }

  /** Переключает слежку из карточки треда, запоминая уже известные ответы. */
  public toggleThread(board: string, op: Post, answers?: Post[]) {
    const key = threadKey(board, op);
    const current = this.entries.get(key) || this.itemFor(op);
    current.seen = answers?.map((p) => p.id);
    this.toggle(key, current);
  }
}

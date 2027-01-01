import {
  readPreference,
  savePreference,
} from "../../core/storage/preferences.ts";
import type { Post } from "../../proto.ts";
import type { WatchEntry } from "./watchlist.model.ts";

/** Команды ручного обновления, смены интервала и отметки прочитанных ответов. */
interface Actions {
  /** Запрашивает обновление страницы по нажатию кнопки. */
  refresh(): void;
  /** Перезапускает опрос после выбора нового интервала. */
  schedule(): void;
  /** Отмечает ответы открытого треда прочитанными при возврате фокуса. */
  read(): void;
}

/** Показывает отслеживаемые треды, счётчики и настройки уведомлений. */
export class WatchListView {
  private readonly events = new AbortController();
  private readonly panel = document.querySelector<HTMLElement>("#watch-list")!;
  private readonly count = document.querySelector<HTMLElement>("#watch-count")!;
  private readonly interval =
    document.querySelector<HTMLSelectElement>("#update-period")!;
  private readonly notify =
    document.querySelector<HTMLInputElement>("#notify")!;
  private title = document.title;

  /** Интервал опроса в секундах. Ноль отключает дополнительные запросы. */
  public get seconds() {
    return Number(this.interval.value);
  }
  /** Возвращает true, пока страница видима и окно находится в фокусе. */
  public get reading() {
    return !document.hidden && document.hasFocus();
  }

  /** Восстанавливает интервал опроса и подключает обновление, уведомления и обработку фокуса. */
  public bind(actions: Actions) {
    const { signal } = this.events;
    const watch = document.querySelector<HTMLDetailsElement>("#watch-window")!;
    watch.open = readPreference("localStorage", "p2ch:watch-open", false);
    watch.addEventListener(
      "toggle",
      () => {
        savePreference("localStorage", "p2ch:watch-open", watch.open);
      },
      { signal },
    );
    try {
      this.interval.value = localStorage.getItem("p2ch:interval") || "30";
    } catch {}
    this.interval.addEventListener(
      "change",
      () => {
        try {
          localStorage.setItem("p2ch:interval", this.interval.value);
        } catch {}
        actions.schedule();
      },
      { signal },
    );
    document
      .querySelector("#refresh")!
      .addEventListener("click", actions.refresh, { signal });
    this.notify.disabled = !("Notification" in window);
    this.notify.addEventListener(
      "change",
      async () => {
        if (!this.notify.checked) return;
        try {
          this.notify.checked =
            (await Notification.requestPermission()) === "granted";
        } catch {
          this.notify.checked = false;
        }
      },
      { signal },
    );
    window.addEventListener("focus", actions.read, { signal });
  }

  /** Снимает обработчики списка и удаляет ссылки на отслеживаемые треды. */
  public destroy() {
    this.events.abort();
    this.panel.replaceChildren();
  }

  /** Предупреждает, что изменения слежки могут потеряться после закрытия страницы. */
  public warn() {
    this.count.title = "Хранение доступно только до закрытия страницы";
  }
  /** Задаёт базовый заголовок страницы без счётчика непрочитанных. */
  public setTitle(value: string) {
    this.title = value;
  }

  /** Показывает разрешённое браузером уведомление, группируя новые ответы по треду. */
  public announce(item: WatchEntry, added: number, key: string) {
    if (added && this.notify.checked && Notification.permission === "granted") {
      try {
        new Notification("p2ch · #" + item.no, {
          body: "Новых ответов: " + added,
          tag: key,
        });
      } catch {}
    }
  }

  /** Обновляет список, заголовок страницы и кнопки слежки с учётом ограничений досок. */
  public draw(
    entries: ReadonlyMap<string, WatchEntry>,
    allowed: (id: string) => boolean,
    toggle: (key: string, entry: WatchEntry) => void,
  ) {
    this.panel.replaceChildren();
    let total = 0;
    for (const [key, item] of entries) {
      if (!item.watch) continue;
      const board = key.split("/")[0];
      const row = document.createElement("div");
      const link = document.createElement("a");
      link.dataset.freenetNoIntercept = "true";
      link.href = "#/" + board + "/" + item.no;
      link.textContent =
        "/" +
        board +
        "/ " +
        (allowed(board) ? item.label : "18+") +
        (item.unread.length ? " (+" + item.unread.length + ")" : "");
      total += item.unread.length;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "×";
      remove.title = "Перестать следить";
      remove.onclick = () => toggle(key, item);
      row.append(link, " ", remove);
      this.panel.append(row);
    }
    if (!this.panel.childElementCount)
      this.panel.textContent = "Нет отслеживаемых тредов";
    this.count.textContent = total ? "Слежка +" + total : "Слежка";
    document.title = (total ? "(" + total + ") " : "") + this.title;
    for (const button of document.querySelectorAll<HTMLButtonElement>(
      "button[data-watch]",
    )) {
      button.textContent = entries.get(button.dataset.watch!)?.watch
        ? "Не следить"
        : "Следить";
    }
  }

  /** Помечает собственные посты и ответы на них, а к первому посту добавляет кнопку слежки. */
  public decorate(
    key: string,
    item: WatchEntry | undefined,
    op: Post,
    post: Post,
    node: HTMLElement,
    meta: HTMLElement,
    onToggle: () => void,
  ) {
    if (item?.mine.includes(post.no)) meta.append(" (мой)");
    if (
      item?.mine.length &&
      Array.from(post.text.matchAll(/>>(\d+)/g)).some((m) =>
        item.mine.includes(Number(m[1])),
      )
    ) {
      node.classList.add("reply-to-me");
      meta.append(" (ответ мне)");
    }
    if (op.id !== post.id) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "file-link";
    button.dataset.watch = key;
    button.textContent = item?.watch ? "Не следить" : "Следить";
    button.onclick = onToggle;
    meta.append(" [", button, "]");
  }
}

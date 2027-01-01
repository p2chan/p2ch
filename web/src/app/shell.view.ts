import { element, link } from "../shared/ui/dom.ts";
import { BOARDS } from "../boards.ts";
import { Routes } from "../shared/router.ts";
import { Retro } from "./retro.ts";

/** Управляет общей разметкой страницы, включая навигацию, форму и предупреждение 18+. */
export class ShellView {
  private readonly events = new AbortController();
  private readonly replyMode =
    document.querySelector<HTMLElement>("#reply-mode")!;
  private readonly back = document.querySelector<HTMLAnchorElement>("#back")!;
  private readonly logo = document.querySelector<HTMLElement>(".logo")!;
  private readonly header = document.querySelector<HTMLElement>("header")!;
  private readonly crumbs =
    document.querySelector<HTMLElement>("#crumbs span")!;
  private readonly home = document.querySelector<HTMLElement>("#home")!;
  private readonly gate = document.querySelector<HTMLElement>("#gate")!;
  public readonly form = document.querySelector<HTMLFormElement>("#form")!;
  private readonly sageRow = document.querySelector<HTMLElement>("#sage-row")!;
  private readonly button =
    document.querySelector<HTMLButtonElement>("#submit")!;
  private readonly status = document.querySelector<HTMLElement>("#status")!;
  private readonly list = document.querySelector<HTMLElement>("#posts")!;
  private readonly pages = document.querySelector<HTMLElement>("#pages")!;

  /** Подключает действия страницы, заполняет список досок и восстанавливает выбранную тему. */
  public bind(submit: () => void, navigate: () => void, unlock: () => void) {
    const { signal } = this.events;
    this.form.addEventListener(
      "submit",
      (event) => {
        event.preventDefault();
        submit();
      },
      { signal },
    );
    window.addEventListener(
      "hashchange",
      () => {
        window.parent.postMessage(
          { __freenet_shell__: true, type: "hash", hash: location.hash },
          "*",
        );
        navigate();
      },
      { signal },
    );
    document
      .querySelector("#retro")!
      .addEventListener("click", () => Retro.toggle(this.home), { signal });
    document
      .querySelector("#adult")!
      .addEventListener("click", unlock, { signal });
    this.renderNav();
    const theme = document.querySelector<HTMLSelectElement>("#theme")!;
    try {
      theme.value =
        localStorage.getItem("p2ch:theme") ??
        (localStorage.getItem("p2ch:dark") === "true" ? "dark" : "classic");
      if (!theme.value) theme.value = "classic";
    } catch {}
    document.documentElement.dataset.theme = theme.value;
    theme.addEventListener(
      "change",
      () => {
        document.documentElement.dataset.theme = theme.value;
        try {
          localStorage.setItem("p2ch:theme", theme.value);
        } catch {}
      },
      { signal },
    );
  }

  /** Убирает посты и пагинацию при смене маршрута. */
  public clear() {
    this.list.replaceChildren();
    this.pages.replaceChildren();
  }

  /** Отключает обработчики страницы и убирает содержимое ленты и анимацию. */
  public destroy() {
    this.events.abort();
    this.clear();
    this.home.querySelector(".flying")?.remove();
  }

  /** Выводит сообщение в строке состояния и меняет подсветку при ошибке. */
  public setStatus(message: string, isError = false) {
    this.status.textContent = message;
    this.status.classList.toggle("error", isError);
  }

  /** Разрешает отправку при наличии связи и блокирует редактирование на время публикации. */
  public busy(connected: boolean, sending: boolean) {
    this.button.disabled = !connected || sending;
    this.form.inert = sending;
  }

  /** Заполняет панели навигации и список на главной из общего справочника досок. */
  private renderNav() {
    for (const nav of document.querySelectorAll(".adminbar")) {
      const links = BOARDS.flatMap(({ id, title }, index) => {
        const node = link(`#/${id}`, id);
        node.title = title;
        return index ? [" / ", node] : [node];
      });
      nav.replaceChildren("[", link("#/", "Главная"), "] [", ...links, "]");
    }
    document.querySelector("#boards")!.replaceChildren(
      ...BOARDS.map(({ id, title, about }) => {
        const item = element("li");
        item.append(link(`#/${id}`, `/${id}/`), ` — ${about || title}`);
        return item;
      }),
    );
  }

  /** Показывает доступные элементы маршрута и возвращает заголовок и ключ черновика. */
  public renderHeader(isAdult: boolean) {
    const { isHome, board, threadNo } = Routes.currentRoute();
    const isLocked = !!board.adult && !isAdult;
    this.logo.textContent = isHome ? "Пидвач" : `Пидвач — ${board.title}`;
    this.back.href = Routes.boardHash();
    const place = threadNo
      ? link(Routes.boardHash(), board.id)
      : element("span", "", board.id);
    place.title = board.title;
    this.crumbs.replaceChildren(
      link("#/", "Пидвач"),
      " ",
      element("i"),
      " ",
      place,
      ...(threadNo
        ? [" ", element("i"), ` Тред #${threadNo}`]
        : []),
    );
    this.header.hidden = isHome;
    this.home.hidden = !isHome;
    this.gate.hidden = !isLocked;
    this.form.hidden = isLocked || isHome;
    this.button.textContent = threadNo ? "Ответить" : "Создать тред";
    const route = this.form.hidden
      ? ""
      : threadNo
        ? Routes.threadHash(threadNo)
        : Routes.boardHash();
    this.replyMode.hidden = isLocked || !threadNo;
    this.sageRow.hidden = !threadNo;
    this.pages.hidden = isLocked || isHome || !!threadNo;
    return { route, title: this.logo.textContent };
  }
}

import { element, link } from "../../shared/ui/dom.ts";
import { Routes } from "../../shared/router.ts";
import type { Post } from "../../proto.ts";
import type { PostView } from "../post/post.view.ts";
import type { BoardPage } from "./board.model.ts";

const ARROWS = `<svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 6l7-4 7 4M2 11l7-4 7 4"/></svg>`;

/** Подбирает русскую форму слова «ответ» для счётчика пропущенных сообщений. */
function countReplies(count: number) {
  const form = new Intl.PluralRules("ru").select(count);
  return `${count} ${form === "one" ? "ответ" : form === "few" ? "ответа" : "ответов"}`;
}

/** Выводит каталог тредов, превью ответов и переходы между страницами. */
export class BoardView {
  private readonly pages = document.querySelector<HTMLElement>("#pages")!;
  private readonly list = document.querySelector<HTMLElement>("#posts")!;
  private readonly posts: PostView;
  private readonly collapsed = new Set<string>();

  /** Использует общее представление постов для заголовков тредов и ответов. */
  public constructor(posts: PostView) {
    this.posts = posts;
  }

  /** Формирует подсказку с числом скрытых ответов и постов с изображениями. */
  private renderOmitted(omitted: Post[]) {
    const withImages = omitted.filter((post) => post.images.length).length;
    const images = withImages ? `, из них ${withImages} с изображениями` : "";
    return element(
      "span",
      "omitted",
      `Пропущено ${countReplies(omitted.length)}${images}. Нажмите «Ответ», чтобы увидеть тред целиком.`,
    );
  }

  /** Создаёт переходы между страницами и скрывает их для одностраничного каталога. */
  private renderPages(count: number, current: number) {
    if (count < 2) {
      this.pages.replaceChildren();
      return;
    }
    const step = (label: string, page: number) => {
      const cell = element("td");
      const go = element("button", "", label);
      go.type = "button";
      go.addEventListener(
        "click",
        () => (location.hash = Routes.boardHash(page)),
      );
      cell.append(page < 0 || page >= count ? label : go);
      return cell;
    };
    const numbers = element("td");
    for (let page = 0; page < count; page++) {
      numbers.append(
        " [",
        page === current
          ? String(page)
          : link(Routes.boardHash(page), String(page)),
        "] ",
      );
    }
    const row = element("tr");
    row.append(
      step("Предыдущая", current - 1),
      numbers,
      step("Следующая", current + 1),
    );
    const table = element("table");
    table.append(row);
    this.pages.replaceChildren(table);
  }

  private renderThread(thread: BoardPage["threads"][number]): HTMLElement {
    const { op, weak, omitted, preview } = thread;
    const section = element("section");
    const isCollapsed = this.collapsed.has(op.id);
    const toggle = element("button", "file-link toggle-thread");
    toggle.innerHTML = ARROWS;
    toggle.type = "button";
    toggle.title = isCollapsed ? "Развернуть тред" : "Свернуть тред";
    toggle.setAttribute("aria-label", toggle.title);
    toggle.setAttribute("aria-expanded", String(!isCollapsed));
    toggle.addEventListener("click", () => {
      if (isCollapsed) this.collapsed.delete(op.id);
      else this.collapsed.add(op.id);
      const next = this.renderThread(thread);
      section.replaceWith(next);
      next
        .querySelector<HTMLButtonElement>(".toggle-thread")!
        .focus({ preventScroll: true });
    });
    const control = element("span", "thread-control", "[");
    control.append(toggle, "]");
    if (isCollapsed) {
      const label = (op.subject || op.text).slice(0, 64);
      const row = element("span", "omitted", "Тред ");
      row.append(
        link(Routes.threadHash(op.no), `#${op.no}`),
        label && ` «${label}»`,
        ` свёрнут, ${countReplies(omitted.length + preview.length)}. `,
        control,
      );
      section.append(row, element("hr"));
      return section;
    }
    const first = this.posts.renderPost(op, op, 1, weak);
    first.querySelector(".reflink")!.parentElement!.append(" ", control);
    section.append(
      first,
      ...(omitted.length ? [this.renderOmitted(omitted)] : []),
      ...preview.map((post, index) =>
        this.posts.renderPost(post, op, omitted.length + index + 2),
      ),
      element("hr"),
    );
    return section;
  }

  /** Заменяет содержимое каталога, сохраняя порядковые номера ответов с учётом пропущенных. */
  public render({ threads, page, count }: BoardPage) {
    this.list.replaceChildren(
      ...threads.map((thread) => this.renderThread(thread)),
    );
    this.renderPages(count, page);
  }
}

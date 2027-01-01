import { element, link } from "../../shared/ui/dom.ts";
import { Routes } from "../../shared/router.ts";
import type { Post } from "../../proto.ts";
import type { PostView } from "../post/post.view.ts";
import type { BoardPage } from "./board.model.ts";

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

  /** Заменяет содержимое каталога, сохраняя порядковые номера ответов с учётом пропущенных. */
  public render({ threads, page, count }: BoardPage) {
    this.list.replaceChildren(
      ...threads.flatMap(({ op, weak, omitted, preview }) => [
        this.posts.renderPost(op, op, 1, weak),
        ...(omitted.length ? [this.renderOmitted(omitted)] : []),
        ...preview.map((post, index) =>
          this.posts.renderPost(post, op, omitted.length + index + 2),
        ),
        element("hr"),
      ]),
    );
    this.renderPages(count, page);
  }
}

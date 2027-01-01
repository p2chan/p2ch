import type { Post } from "../../proto.ts";
import { element } from "../../shared/ui/dom.ts";
import type { PostView } from "../post/post.view.ts";

/** Выводит первый пост и все ответы треда с сохранением раскрытых изображений. */
export class ThreadView {
  private readonly list = document.querySelector<HTMLElement>("#posts")!;
  private readonly posts: PostView;

  /** Использует те же карточки постов, что и каталог доски. */
  public constructor(posts: PostView) {
    this.posts = posts;
  }

  /** Убирает старую ленту, когда запрошенный тред не найден. */
  public clear() {
    this.list.replaceChildren();
  }

  /** Заменяет посты треда и раскрывает изображения, открытые до обновления. */
  public render(op: Post, answers: Post[], weakOp: boolean, weak: Set<string>) {
    const expanded = new Set(
      Array.from(
        this.list.querySelectorAll<HTMLImageElement>(
          '.thumb[aria-expanded="true"] img',
        ),
        (img) => img.src,
      ),
    );
    this.list.replaceChildren(
      this.posts.renderPost(op, op, 1, weakOp),
      ...answers.map((post, index) =>
        this.posts.renderPost(post, op, index + 2, weak.has(post.id)),
      ),
      element("hr"),
    );
    for (const img of this.list.querySelectorAll<HTMLImageElement>(
      ".thumb img",
    )) {
      if (expanded.has(img.src))
        img.parentElement!.setAttribute("aria-expanded", "true");
    }
  }
}

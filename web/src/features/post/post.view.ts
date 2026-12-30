import { element, link } from "../../shared/ui/dom.ts";
import { Routes } from "../../shared/router.ts";
import { Scope, type Post } from "../../proto.ts";
import { createSlot } from "../mining/mining.ts";

const DAYS = ["Вск", "Пнд", "Втр", "Срд", "Чтв", "Птн", "Сбт"];
const MONTHS = [
  "Янв",
  "Фев",
  "Мар",
  "Апр",
  "Май",
  "Июн",
  "Июл",
  "Авг",
  "Сен",
  "Окт",
  "Ноя",
  "Дек",
];
const GET = /^(\d)(\1+|0{2,})$/;
const LUCKY_END = /(\d)\1{3,}$/;

/** Форматирует время публикации по местному часовому поясу с русскими сокращениями даты. */
function formatTime(time: number) {
  const date = new Date(time);
  const day = String(date.getDate()).padStart(2, "0");
  return `${DAYS[date.getDay()]} ${day} ${MONTHS[date.getMonth()]} ${date.getFullYear()} ${date.toLocaleTimeString("ru")}`;
}

/** Данные и обработчики для переходов, цитирования, слежки и домайнинга внутри поста. */
interface PostContext {
  /** Добавляет отметки собственных постов и ответов, а также кнопку слежки за тредом. */
  decorate(
    board: string,
    op: Post,
    post: Post,
    node: HTMLElement,
    meta: HTMLElement,
    answers?: Post[],
  ): void;
  replies: ReadonlyMap<string, Post[]>;
  /** Вставляет номер поста в активный редактор. */
  quote(no: number): void;
  /** Отправляет результат домайнинга в контракт поста и возвращает обновлённую запись. */
  like(scope: string, post: Post, like: Uint8Array): Promise<Post>;
  /** Перечитывает текущую страницу после изменения ранга поста. */
  refresh(): Promise<void>;
}

/** Отображает посты в каталоге и треде, переиспользуя адреса вложений и открытый автомат. */
export class PostView {
  private readonly context: PostContext;
  private readonly imageUrls = new Map<string, string>();
  private slot: ReturnType<typeof createSlot> | null = null;

  /** Связывает элементы поста с действиями страницы и кэшем ответов. */
  public constructor(context: PostContext) {
    this.context = context;
  }

  /** Создаёт временный URL один раз для каждой пары идентификатора поста и номера вложения. */
  private imageUrl(post: Post, index: number) {
    const key = `${post.id}/${index}`;
    if (!this.imageUrls.has(key)) {
      const image = post.images[index];
      const type = image[0] === 0xff ? "image/jpeg" : "image/webp";
      this.imageUrls.set(
        key,
        URL.createObjectURL(new Blob([image as BlobPart], { type })),
      );
    }
    return this.imageUrls.get(key)!;
  }

  /** Подсвечивает целевой пост и прокручивает его в центр окна. */
  private showPost(no: number) {
    document.querySelector(".post.target")?.classList.remove("target");
    const target = document.getElementById(`p${no}`);
    target?.classList.add("target");
    target?.scrollIntoView({ block: "center" });
  }

  /** Выделяет цитаты и превращает номера ответов в ссылки с текстовой подсказкой. */
  private renderText(text: string) {
    const body = element("div", "body");
    text.split("\n").forEach((line, index) => {
      if (index) body.append("\n");
      const isQuote = line.startsWith(">") && !/^>>\d/.test(line);
      const row = element("span", isQuote ? "quote" : "");
      for (const part of line.split(/(>>\d+)/)) {
        const no = part.match(/^>>(\d+)$/)?.[1];
        if (!no) {
          row.append(part);
          continue;
        }
        const reference = link(location.hash || Routes.boardHash(), part);
        reference.addEventListener("mouseenter", () => {
          reference.title =
            document
              .querySelector(`#p${no} .body`)
              ?.textContent?.slice(0, 500) || "";
        });
        reference.addEventListener("click", (event) => {
          event.preventDefault();
          this.showPost(Number(no));
        });
        row.append(reference);
      }
      body.append(row);
    });
    return body;
  }

  /** Создаёт миниатюры с переключением размера и подписи с параметрами изображений. */
  private renderFiles(post: Post) {
    const info = element(
      "span",
      "filesize",
      post.images.length > 1 ? "Файлы: " : "Файл: ",
    );
    const thumbs = element("div", "thumbs");
    post.images.forEach((bytes, index) => {
      const name = `${post.no}-${index + 1}.${bytes[0] === 0xff ? "jpg" : "webp"}`;
      const size = element("em", "", `${Math.ceil(bytes.length / 1024)}кб`);
      const image = element("img");
      image.addEventListener(
        "load",
        () =>
          (size.textContent += `, ${image.naturalWidth}×${image.naturalHeight}`),
        { once: true },
      );
      image.src = this.imageUrl(post, index);
      image.alt = name;
      const thumb = element("button", "thumb");
      const fileLink = element("button", "file-link", name);
      for (const toggle of [thumb, fileLink]) {
        toggle.type = "button";
        toggle.addEventListener("click", () =>
          thumb.setAttribute(
            "aria-expanded",
            String(thumb.ariaExpanded !== "true"),
          ),
        );
      }
      thumb.setAttribute("aria-expanded", "false");
      thumb.append(image);
      thumbs.append(thumb);
      info.append(index ? ", " : "", fileLink, " (", size, ")");
    });
    return [
      info,
      " ",
      element(
        "span",
        "thumbnailmsg",
        "Показана уменьшенная копия, оригинал по клику.",
      ),
      element("br"),
      thumbs,
    ];
  }

  /** Останавливает активный автомат и освобождает временные адреса вложений страницы. */
  public destroy() {
    this.reset();
  }

  /** При смене маршрута закрывает автомат и отзывает все URL из кэша изображений. */
  public reset() {
    this.closeSlot();
    for (const url of this.imageUrls.values()) URL.revokeObjectURL(url);
    this.imageUrls.clear();
  }

  /** Освобождает ресурсы открытого автомата и удаляет его из поста. */
  public closeSlot() {
    this.slot?.presenter.destroy();
    this.slot = null;
  }

  /** Закрывает повторно выбранный автомат или открывает его для другого поста. */
  private toggleSlot(post: Post, scope: string, node: HTMLElement) {
    const isOpen = this.slot?.presenter.postId === post.id;
    this.closeSlot();
    if (isOpen) return;
    this.slot = createSlot(post, async (like) => {
      const liked = await this.context.like(scope, post, like);
      void this.context.refresh();
      return liked;
    });
    node.append(this.slot.node);
  }

  /** Собирает карточку поста и возвращает в неё активный автомат после обновления ленты. */
  public renderPost(post: Post, op: Post, ordinal: number, isWeak = false) {
    const threadNo = op.no;
    const isOp = ordinal === 1;
    const node = element("article", isOp ? "post" : "post reply");
    node.id = `p${post.no}`;
    const meta = element("div");
    if (post.subject) meta.append(element("span", "title", post.subject), " ");
    if (post.sage) meta.append(element("span", "sage", "sage"), " ");
    meta.append(formatTime(post.time), " ");
    const luckyEnd = String(post.no).match(LUCKY_END)?.[0] || "";
    const number = link(
      Routes.threadHash(threadNo),
      `#${String(post.no).slice(0, -luckyEnd.length || undefined)}`,
    );
    if (luckyEnd) number.append(element("span", "get", luckyEnd));
    number.className = "reflink";
    const place = element(
      "span",
      GET.test(String(ordinal)) ? "ordinal get" : "ordinal",
      `№${ordinal}`,
    );
    place.title = "Номер по порядку в треде";
    meta.append(number, " ", place);
    if (post.isLiked) {
      const power = element("span", "power", `×${Math.round(post.power)}`);
      power.title = "Во сколько раз больше работы вложено, чем в обычный пост";
      meta.append(" ", power);
    }
    if (isWeak) meta.append(" ", element("span", "weak", "на вылет"));
    if (Routes.currentRoute().threadNo) {
      const boardId = Routes.currentRoute().board.id;
      const mine = element(
        "button",
        "file-link",
        isOp ? "Домайнить тред" : "Домайнить",
      );
      mine.type = "button";
      mine.addEventListener("click", () =>
        this.toggleSlot(
          post,
          isOp ? boardId : Scope.thread(boardId, op.id),
          node,
        ),
      );
      meta.append(" [", mine, "]");
      number.addEventListener("click", (event) => {
        event.preventDefault();
        this.context.quote(post.no);
      });
    } else if (isOp) {
      meta.append(" [", link(Routes.threadHash(threadNo), "Ответ"), "]");
    }
    this.context.decorate(
      Routes.currentRoute().board.id,
      op,
      post,
      node,
      meta,
      this.context.replies.get(op.id),
    );
    const files = post.images.length ? this.renderFiles(post) : [];
    node.append(
      ...(isOp ? [...files, meta] : [meta, ...files]),
      this.renderText(post.text),
    );
    if (this.slot?.presenter.postId === post.id) {
      this.slot.presenter.update(post);
      node.append(this.slot.node);
    }
    return node;
  }
}

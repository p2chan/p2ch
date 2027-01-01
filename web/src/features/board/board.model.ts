import { MAX_IMAGE_POSTS, MAX_TEXT_POSTS, type Post } from "../../proto.ts";

const PREVIEW_REPLIES = 5;
const THREADS_PER_PAGE = 20;
const CLOCK_SKEW = 10 * 60 * 1000;
const WEAK_POSTS = 5;

/** Отмечает кандидатов на вытеснение отдельно для заполненных квот текста и изображений. */
export function findWeakPosts(posts: Post[]) {
  const weakest = [false, true].flatMap((hasImages) => {
    const rivals = posts
      .filter((post) => post.images.length > 0 === hasImages)
      .sort((a, b) => (a.rank < b.rank ? -1 : 1));
    return rivals.length < (hasImages ? MAX_IMAGE_POSTS : MAX_TEXT_POSTS)
      ? []
      : rivals.slice(-WEAK_POSTS);
  });
  return new Set(weakest.map((post) => post.id));
}

/** Хранит ответы по идентификаторам тредов и формирует страницы каталога. */
export class BoardModel {
  public readonly replies = new Map<string, Post[]>();

  /** Учитывает время первого поста и ответов без Sage, отбрасывая даты за пределами допустимой погрешности. */
  private bumpTime(op: Post, now: number) {
    const limit = now + CLOCK_SKEW;
    const times = [
      op,
      ...(this.replies.get(op.id) || []).filter((post) => !post.sage),
    ].map((post) => post.time);
    return Math.max(0, ...times.filter((time) => time <= limit));
  }

  /** Сортирует треды по времени подъёма и делит ответы на пропущенные и видимые в превью. */
  public page(posts: Post[], requested: number, now = Date.now()) {
    const weak = findWeakPosts(posts);
    const sorted = posts
      .map((op) => ({ op, bump: this.bumpTime(op, now) }))
      .sort((a, b) => b.bump - a.bump);
    const count = Math.ceil(sorted.length / THREADS_PER_PAGE);
    const page = Math.min(requested, Math.max(0, count - 1));
    const start = page * THREADS_PER_PAGE;
    const threads = sorted
      .slice(start, start + THREADS_PER_PAGE)
      .map(({ op }) => {
        const answers = this.replies.get(op.id) ?? [];
        return {
          op,
          weak: weak.has(op.id),
          omitted: answers.slice(0, -PREVIEW_REPLIES),
          preview: answers.slice(-PREVIEW_REPLIES),
        };
      });
    return { page, count, threads };
  }
}

/** Срез каталога с номером страницы, числом страниц и превью тредов. */
export type BoardPage = ReturnType<BoardModel["page"]>;

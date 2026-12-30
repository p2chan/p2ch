import type { Post } from "../../proto.ts";

/** Номера собственных публикаций и идентификаторы непрочитанных и ранее загруженных ответов. */
interface ReadState {
  mine: number[];
  unread: string[];
  seen?: string[];
}

/** Сохранённая запись треда с подписью, флагом слежки и состоянием чтения. */
export interface WatchEntry extends ReadState {
  no: number;
  label: string;
  watch: boolean;
}

/** Обновляет непрочитанные и возвращает число новых ответов. Первая загрузка задаёт точку отсчёта. */
export function updateRead(
  entry: ReadState,
  posts: Pick<Post, "id" | "no">[],
  reading: boolean,
) {
  const previous = new Set(entry.seen);
  const unread = new Set(entry.unread);
  let added = 0;
  for (const post of posts) {
    if (reading || entry.mine.includes(post.no)) unread.delete(post.id);
    else if (entry.seen && !previous.has(post.id) && !unread.has(post.id)) {
      unread.add(post.id);
      added++;
    }
  }
  entry.seen = posts.map((p) => p.id);
  entry.unread = entry.seen.filter((id) => unread.has(id));
  return added;
}

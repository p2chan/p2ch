import type { WatchEntry } from "./watchlist.model.ts";
import {
  readPreference,
  savePreference,
} from "../../core/storage/preferences.ts";

const prefix = "p2ch:watch:v1:";
const validKey = (key: string) => /^[a-z]+\/[a-f0-9]{64}$/.test(key);

/** Восстанавливает записи слежки из локального хранилища по префиксу и адресу треда. */
export function loadEntries() {
  const entries = new Map<string, WatchEntry>();
  try {
    for (const name of Object.keys(localStorage)) {
      if (!name.startsWith(prefix)) continue;
      const key = name.slice(prefix.length);
      if (!validKey(key)) continue;
      const entry = readPreference<WatchEntry | null>(
        "localStorage",
        name,
        null,
      );
      if (
        entry &&
        Number.isSafeInteger(entry.no) &&
        Array.isArray(entry.mine) &&
        Array.isArray(entry.unread)
      ) {
        entries.set(key, entry);
      }
    }
  } catch {
    /* The hosted sandbox may disable storage. */
  }
  return entries;
}

/** Сохраняет одну запись слежки, а при отсутствии значения удаляет её. */
export function storeEntry(key: string, entry?: WatchEntry) {
  return savePreference("localStorage", prefix + key, entry);
}

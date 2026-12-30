/** Читает JSON из хранилища браузера и возвращает резервное значение при отсутствии или ошибке чтения. */
export function readPreference<T>(
  area: "localStorage" | "sessionStorage",
  key: string,
  fallback: T,
): T {
  try {
    const value = window[area].getItem(key);
    return value === null ? fallback : (JSON.parse(value) ?? fallback);
  } catch {
    return fallback;
  }
}

/** Сохраняет JSON либо удаляет запись при undefined. Возвращает признак успеха. */
export function savePreference(
  area: "localStorage" | "sessionStorage",
  key: string,
  value: unknown,
) {
  try {
    if (value === undefined) window[area].removeItem(key);
    else window[area].setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

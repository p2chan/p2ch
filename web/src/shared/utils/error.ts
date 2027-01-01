/** Извлекает сообщение исключения или строковое представление другого выброшенного значения. */
export function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

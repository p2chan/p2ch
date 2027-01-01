/** Снимок прогресса. Поля best и like образуют пару, last служит для анимации, attempts содержит накопленное число попыток. */
export interface Sample {
  best: Uint8Array;
  like: Uint8Array;
  last: Uint8Array;
  attempts: number;
}

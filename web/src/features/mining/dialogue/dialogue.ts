import PHRASES from "./phrases.json" with { type: "json" };

/** События, для которых в словаре есть реплики. */
type Outcome = keyof typeof PHRASES;

/** Подбирает реплики для событий автомата по группам из phrases.json. */
export class Dialogue {
  /** Выбирает случайную реплику с именем автора. Каждая строка имеет одинаковый шанс независимо от числа реплик у автора. */
  public static pick(outcome: Outcome) {
    const speakers = Object.entries(PHRASES[outcome]);
    const total = speakers.reduce((sum, [, lines]) => sum + lines.length, 0);
    let index = Math.floor(Math.random() * total);
    for (const [speaker, lines] of speakers) {
      if (index < lines.length) return speaker + ": " + lines[index];
      index -= lines.length;
    }
    throw new Error("Нет реплик для " + outcome);
  }
}

/** Описание доски для навигации, главной страницы и проверки ограничения 18+. */
export type BoardInfo = {
  id: string;
  title: string;
  about?: string;
  adult?: boolean;
};

export const BOARDS: BoardInfo[] = [
  { id: "b", title: "Бред" },
  { id: "a", title: "Аниме" },
  { id: "vg", title: "Видеоигры" },
  { id: "mu", title: "Музыка" },
  { id: "tv", title: "Кино" },
  { id: "fri", title: "Пятница" },
  { id: "nsfw", title: "NSFW", about: "для взрослых, 18+", adult: true },
  {
    id: "d",
    title: "О работе p2ch",
    about: "О работе p2ch: вопросы, жалобы, предложения",
  },
];

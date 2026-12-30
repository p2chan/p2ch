import { BOARDS } from "../boards.ts";

/** Разбирает адреса страниц и формирует ссылки в пределах текущей доски. */
export class Routes {
  /** Читает доску, страницу и номер треда из хеша URL. Неизвестный адрес ведёт на главную. */
  public static currentRoute() {
    const [, id, page, thread] =
      location.hash.match(/^#\/(\w+)(?:\/page\/(\d+)|\/(\d+))?$/) || [];
    const board = BOARDS.find((item) => item.id === id);
    if (!board) return { isHome: true, board: BOARDS[0], page: 0, threadNo: 0 };
    return {
      isHome: false,
      board,
      page: Number(page) || 0,
      threadNo: Number(thread) || 0,
    };
  }

  /** Формирует адрес каталога, опуская номер первой страницы. */
  public static boardHash(page = 0) {
    const { board } = this.currentRoute();
    return page ? `#/${board.id}/page/${page}` : `#/${board.id}`;
  }

  /** Формирует ссылку на тред по номеру первого поста на текущей доске. */
  public static threadHash(threadNo: number) {
    return `${this.boardHash()}/${threadNo}`;
  }
}

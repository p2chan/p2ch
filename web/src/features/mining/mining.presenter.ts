import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { BoardCodec, type Post } from "../../proto.ts";
import { POW_BITS } from "../../core/protocol/model.ts";
import type { MiningView } from "./ui/mining.view.ts";
import type { MiningSession } from "./engine/mining.service.ts";
import type { Sample } from "./engine/mining.model.ts";
import { errorText } from "../../shared/utils/error.ts";

const DURATION = 5000;

/** Команды управления активным раундом. */
type Session = Pick<MiningSession, "stop" | "shake">;
/** Фабрика вычислителя с обработчиками прогресса и ошибок. */
type StartSession = (
  device: string,
  id: Uint8Array,
  report: (sample: Sample) => void,
  fail: (message: string) => void,
) => Session;
/** Доступные презентеру операции представления без прямого обращения к DOM. */
type Display = Omit<MiningView, "node">;

/** Ведёт раунд автомата от запуска до сравнения с рекордом и подтверждения от ноды. */
export class MiningPresenter {
  private readonly view: Display;
  private readonly launch: StartSession;
  private readonly send: (like: Uint8Array) => Promise<Post>;
  private worker: Session | null = null;
  private record: Post;
  private sending = false;
  private destroyed = false;

  /** Связывает действия пользователя с сессией и показывает исходный рекорд поста. */
  public constructor(
    view: Display,
    post: Post,
    launch: StartSession,
    send: (like: Uint8Array) => Promise<Post>,
  ) {
    this.view = view;
    this.record = post;
    this.launch = launch;
    this.send = send;
    view.bind(
      () => (this.worker ? this.stop() : this.start()),
      () => this.start(),
      () => this.worker?.shake(),
    );
    view.showRecord(post.power);
  }

  /** Идентификатор поста, к которому нужно прикрепить автомат после обновления треда. */
  public get postId() {
    return this.record.id;
  }

  /** Принимает улучшенный рекорд из сети, не прерывая текущий раунд. */
  public update(fresh: Post) {
    if (fresh.rank < this.record.rank) this.record = fresh;
    this.view.showRecord(this.record.power);
  }

  /** Останавливает сессию и возвращает элементы управления в исходное состояние. */
  private releaseWorker() {
    this.worker?.stop();
    this.worker = null;
    this.view.idle();
  }

  /** Закрывает автомат и запрещает обновление его интерфейса после завершения отправки. */
  public destroy() {
    this.destroyed = true;
    this.releaseWorker();
    this.view.destroy();
  }

  /** Сравнивает результат с последним известным рекордом и отправляет только улучшение. Удача показывает, во сколько раз хеш лучше среднего для этого числа попыток. */
  private async finish(best: Uint8Array, like: Uint8Array, attempts: number) {
    this.releaseWorker();
    this.view.showHash(best, best);
    const power = BoardCodec.rankPower(best);
    if (bytesToHex(best) >= this.record.rank) {
      this.view.missed(power, this.record.power);
      return;
    }
    this.sending = true;
    this.view.status("Записываю рекорд…");
    try {
      const liked = await this.send(like);
      if (this.destroyed) return;
      this.update(liked);
      this.view.showWin(power, (power * 2 ** POW_BITS) / attempts);
    } catch (error) {
      if (!this.destroyed) this.view.showFail(errorText(error));
    } finally {
      this.sending = false;
      if (!this.destroyed) this.view.status("");
    }
  }

  /** Прерывает раунд по кнопке пользователя без отправки результата. */
  public stop() {
    if (!this.worker) return;
    this.releaseWorker();
    this.view.stopped();
  }

  /** Запускает один раунд, если автомат свободен. Во время отправки повторный запуск игнорируется. */
  public start() {
    if (this.destroyed || this.sending || this.worker) return;
    this.view.spinning();
    const startTime = performance.now();
    let shown = 0;
    this.worker = this.launch(
      this.view.selectedDevice,
      hexToBytes(this.record.id),
      ({ best, like, last, attempts }) => {
        const now = performance.now();
        const elapsed = now - startTime;
        if (elapsed >= DURATION) {
          void this.finish(best, like, attempts);
          return;
        }
        const rate = attempts / (elapsed * 1000);
        const speed =
          rate >= 1000
            ? (rate / 1000).toFixed(2) + " GH/s"
            : rate.toFixed(1) + " MH/s";
        this.view.status(
          `майню… ${Math.ceil((DURATION - elapsed) / 1000)} с · ${speed}`,
        );
        if (now - shown < (this.view.reducedMotion ? 1000 : 80)) return;
        shown = now;
        this.view.showHash(best, last);
      },
      (message: string) => {
        this.releaseWorker();
        this.view.showFail(message);
      },
    );
  }
}

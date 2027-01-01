import type { Sample } from "./mining.model.ts";
import { GpuMiner } from "./gpu.ts";

/** Обработчик очередного снимка прогресса. */
type Report = (sample: Sample) => void;
/** Минимальный набор операций воркера, которым управляет сессия. */
type MiningWorker = Pick<
  Worker,
  "postMessage" | "terminate" | "onmessage" | "onerror"
>;

/** Объединяет отчёты воркеров, сохраняя лучший результат и последнее значение счётчика каждого воркера. */
export function aggregate(count: number, onReport: Report) {
  const attempts = Array<number>(count).fill(0);
  let winner: Sample | undefined;
  return (index: number, sample: Sample) => {
    attempts[index] = sample.attempts;
    const previous = winner?.best;
    const diff = previous
      ? sample.best.findIndex((byte, i) => byte !== previous[i])
      : -1;
    if (!winner || (diff >= 0 && sample.best[diff] < winner.best[diff]))
      winner = sample;
    onReport({
      best: winner.best,
      like: winner.like,
      last: sample.last,
      attempts: attempts.reduce((a, b) => a + b),
    });
  };
}

/** Управляет одним запуском WebGPU или группы CPU-воркеров. */
export class MiningSession {
  private readonly fail: (message: string) => void;
  private readonly workers: MiningWorker[];
  private readonly controller;
  private readonly shuffle;
  private readonly error;

  /** Сразу запускает выбранное устройство. Принимает идентификатор поста в байтах и обработчики прогресса и ошибок. */
  public constructor(
    device: string,
    id: Uint8Array,
    WorkerClass: new () => MiningWorker,
    report: Report,
    fail: (message: string) => void,
  ) {
    this.fail = fail;
    this.workers = [];
    this.controller = new AbortController();
    this.shuffle = { value: 0 };
    this.error = (cause: unknown) => {
      if (!this.controller.signal.aborted)
        this.fail(
          cause instanceof Error
            ? cause.message
            : "Не удалось запустить майнинг",
        );
    };
    if (device === "gpu") {
      GpuMiner.mine(id, this.controller.signal, report, this.shuffle).catch(
        this.error,
      );
    } else {
      const count = Number(device);
      const accept = aggregate(count, report);
      try {
        for (let i = 0; i < count; i++) {
          const worker = new WorkerClass();
          this.workers.push(worker);
          worker.onmessage = ({ data }: MessageEvent<Sample>) => {
            if (!this.controller.signal.aborted) accept(i, data);
          };
          worker.onerror = this.error;
          worker.postMessage(id);
        }
      } catch (cause) {
        queueMicrotask(() => this.error(cause));
      }
    }
  }

  /** Просит активные вычислители сменить стартовую позицию, сохранив текущий рекорд. */
  public shake() {
    this.shuffle.value++;
    this.workers.forEach((worker) => worker.postMessage("shake"));
  }

  /** Отключает обработку запоздавших отчётов и останавливает все вычислители сессии. */
  public stop() {
    this.controller.abort();
    this.workers.forEach((worker) => worker.terminate());
  }
}

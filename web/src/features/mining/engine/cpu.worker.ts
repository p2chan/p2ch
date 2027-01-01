import { blake3 } from "@noble/hashes/blake3.js";

const SLICE = 100;
const BATCH = 500;

const scope = self as unknown as {
  onmessage: (event: MessageEvent) => void;
  postMessage: (message: unknown) => void;
};

/** Хранит состояние вычислений одного фонового воркера. */
class CpuMiner {
  private readonly input = new Uint8Array(40);
  private readonly counter = new DataView(this.input.buffer);
  private attempts = 0;
  private best = new Uint8Array(32).fill(0xff);
  private like = new Uint8Array(8);

  /** Сравнивает результат с рекордом по первому различающемуся байту. */
  private isSmaller(hash: Uint8Array) {
    const index = hash.findIndex((byte, at) => byte !== this.best[at]);
    return index >= 0 && hash[index] < this.best[index];
  }

  /** Обновляет случайную часть рабочего буфера, сохраняя идентификатор поста. */
  private shake() {
    crypto.getRandomValues(this.input.subarray(32));
  }

  /** Обрабатывает один временной отрезок и уступает управление очереди сообщений перед следующим. */
  private mine() {
    let last = this.best;
    for (const end = performance.now() + SLICE; performance.now() < end;) {
      this.attempts += BATCH;
      for (let i = 0; i < BATCH; i++) {
        this.counter.setUint32(32, this.counter.getUint32(32) + 1);
        last = blake3(this.input) as Uint8Array<ArrayBuffer>;
        if (last[0] <= this.best[0] && this.isSmaller(last)) {
          this.best = last as Uint8Array<ArrayBuffer>;
          this.like = this.input.slice(32);
        }
      }
    }
    scope.postMessage({
      best: this.best,
      like: this.like,
      last,
      attempts: this.attempts,
    });
    setTimeout(() => this.mine());
  }

  /** Принимает идентификатор поста для запуска или команду сменить стартовую позицию. */
  public receive(data: Uint8Array | "shake") {
    this.shake();
    if (data === "shake") return;
    this.input.set(data);
    this.mine();
  }
}

const miner = new CpuMiner();
scope.onmessage = ({ data }) => miner.receive(data);

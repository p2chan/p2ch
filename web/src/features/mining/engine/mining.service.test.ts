import test from "node:test";
import assert from "node:assert/strict";
import type { Sample } from "./mining.model.ts";
import { aggregate, MiningSession } from "./mining.service.ts";

test("worker reports keep proof paired with best result and sum latest counters", () => {
  let result: Sample | undefined;
  const sample = (best: number[], proof: number, attempts: number): Sample => ({
    best: Uint8Array.from(best),
    like: Uint8Array.of(proof),
    last: Uint8Array.from(best),
    attempts,
  });
  const receive = aggregate(2, (value) => {
    result = value;
  });
  receive(0, sample([1, 8], 1, 5));
  receive(1, sample([1, 2], 2, 3));
  receive(0, sample([2, 0], 3, 9));
  assert.ok(result);
  assert.deepEqual(result.like, Uint8Array.of(2));
  assert.deepEqual(result.best, Uint8Array.of(1, 2));
  assert.equal(result.attempts, 12);
});

test("shake reaches each worker and cancellation ignores queued messages", () => {
  const workers: FakeWorker[] = [];
  const id = new Uint8Array(32);
  /** Тестовый воркер, который протоколирует команды без запуска вычислений. */
  class FakeWorker {
    messages: unknown[] = [];
    closed = false;
    onerror: Worker["onerror"] = null;
    onmessage: ((event: MessageEvent<Sample>) => void) | null = null;
    /** Регистрирует экземпляр для проверки размера группы. */
    constructor() {
      workers.push(this);
    }
    /** Запоминает команды в порядке получения. */
    postMessage(data: unknown) {
      this.messages.push(data);
    }
    /** Отмечает остановку для проверки освобождения ресурсов. */
    terminate() {
      this.closed = true;
    }
  }
  const task = new MiningSession(
    "3",
    id,
    FakeWorker,
    () => assert.fail(),
    (message) => assert.fail(message),
  );
  task.shake();
  task.stop();
  assert.equal(workers.length, 3);
  for (const worker of workers) {
    assert.deepEqual(worker.messages, [id, "shake"]);
    assert.ok(worker.closed);
    worker.onmessage?.(
      new MessageEvent<Sample>("message", {
        data: { best: id, like: id, last: id, attempts: 1 },
      }),
    );
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { WatchListPresenter } from "./watchlist.presenter.ts";

test("destroy stops polling and ignores refresh completions after disposal", async () => {
  let draws = 0;
  let refreshes = 0;
  let destroyed = false;
  let resolve!: () => void;
  const pending = new Promise<void>((done) => {
    resolve = done;
  });
  const presenter = new WatchListPresenter(
    {
      connected: () => true,
      allowed: () => true,
      inThread: () => true,
      refresh: () => {
        refreshes++;
        return pending;
      },
      fetchThread: async () => assert.fail("unexpected fetch"),
    },
    {
      /** Оставляет запуск опроса под контролем теста. */
      bind() {},
      /** Не показывает предупреждение о недоступном хранилище в Node.js. */
      warn() {},
      /** Сохраняет независимость теста от заголовка вкладки. */
      setTitle() {},
      /** Не запрашивает системные уведомления в тестовой среде. */
      announce() {},
      seconds: 30,
      reading: true,
      /** Подсчитывает отрисовки, чтобы обнаружить обновление уже закрытого списка. */
      draw() {
        draws++;
      },
      /** Отмечает освобождение представления во время незавершённого запроса. */
      destroy() {
        destroyed = true;
      },
    },
  );
  const polling = presenter.poll();
  await presenter.poll();
  presenter.destroy();
  resolve();
  await polling;
  await presenter.poll();
  assert.ok(destroyed);
  assert.equal(draws, 1);
  assert.equal(refreshes, 1);
});

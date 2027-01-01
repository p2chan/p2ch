import LikeWorker from "./engine/cpu.worker.ts?worker&inline";
import type { Post } from "../../proto.ts";
import { MiningSession } from "./engine/mining.service.ts";
import { MiningPresenter } from "./mining.presenter.ts";
import { MiningView } from "./ui/mining.view.ts";

/** Связывает автомат с вычислителями и отправкой результата для одного поста. */
export function createSlot(
  post: Post,
  send: (like: Uint8Array) => Promise<Post>,
) {
  const view = new MiningView();
  const presenter = new MiningPresenter(
    view,
    post,
    (device, id, report, fail) =>
      new MiningSession(device, id, LikeWorker, report, fail),
    send,
  );
  return { presenter, node: view.node };
}

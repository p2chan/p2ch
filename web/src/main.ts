import { Application } from "./app/application.ts";
import { Client } from "./proto.ts";
import wasmUrl from "./contract.wasm?inline";

const wasm = Uint8Array.from(
  atob(wasmUrl.slice(wasmUrl.indexOf(",") + 1)),
  (char) => char.charCodeAt(0),
);
const app = new Application(new Client(wasm));
app.start();

/** Освобождает приложение при уходе со страницы, если браузер не сохраняет её для возврата. */
function onPageHide(event: PageTransitionEvent) {
  if (!event.persisted) app.destroy();
}

window.addEventListener("pagehide", onPageHide);
import.meta.hot?.dispose(() => {
  window.removeEventListener("pagehide", onPageHide);
  app.destroy();
});

import wasmUrl from "./contract.wasm?inline";
import { BOARDS } from "./boards.ts";
import { compressImages } from "./image.ts";
import { Client, encodeDelta, MAX_IMAGE_POSTS, MAX_TEXT_POSTS, threadScope } from "./proto.ts";
import type { Board, Post } from "./proto.ts";
import { toggleFlyingImages } from "./retro.ts";
import { openSlot } from "./slot.ts";
import type { Slot } from "./slot.ts";

const PREVIEW_REPLIES = 5;
const THREADS_PER_PAGE = 20;
const DAYS = ["Вск", "Пнд", "Втр", "Срд", "Чтв", "Птн", "Сбт"];
const MONTHS = ["Янв", "Фев", "Мар", "Апр", "Май", "Июн", "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек"];
const CLOCK_SKEW = 10 * 60 * 1000;
const RECONNECT_DELAY = 3000;
const PARALLEL_LOADS = 6;
const SLOW_LOAD = 3000;
const WEAK_POSTS = 5;
const GET = /^(\d)(\1+|0{2,})$/;
const LUCKY_END = /(\d)\1{3,}$/;

const replyMode = document.querySelector<HTMLElement>("#reply-mode")!;
const back = document.querySelector<HTMLAnchorElement>("#back")!;
const logo = document.querySelector<HTMLElement>(".logo")!;
const header = document.querySelector<HTMLElement>("header")!;
const home = document.querySelector<HTMLElement>("#home")!;
const gate = document.querySelector<HTMLElement>("#gate")!;
const form = document.querySelector<HTMLFormElement>("#form")!;
const sageRow = document.querySelector<HTMLElement>("#sage-row")!;
const button = document.querySelector<HTMLButtonElement>("#submit")!;
const textField = form.elements.namedItem("text") as HTMLTextAreaElement;
const status = document.querySelector<HTMLElement>("#status")!;
const list = document.querySelector<HTMLElement>("#posts")!;
const pages = document.querySelector<HTMLElement>("#pages")!;

const wasm = Uint8Array.from(atob(wasmUrl.slice(wasmUrl.indexOf(",") + 1)), (char) => char.charCodeAt(0));
const client = new Client(wasm);
const imageUrls = new Map<string, string>();
const replies = new Map<string, Post[]>();
let visit = 0;
let connected = false;
let sending = false;
let isAdult = false;
let slot: Slot | null = null;

function setStatus(message: string, isError = false) {
  status.textContent = message;
  status.classList.toggle("error", isError);
}

function updateButton() {
  button.disabled = !connected || sending;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function link(href: string, text: string) {
  const node = element("a", "", text);
  node.href = href;
  node.dataset.freenetNoIntercept = "true";
  return node;
}

function currentRoute() {
  const [, id, page, thread] = location.hash.match(/^#\/(\w+)(?:\/page\/(\d+)|\/(\d+))?$/) || [];
  const board = BOARDS.find((item) => item.id === id);
  if (!board) return { isHome: true, board: BOARDS[0], page: 0, threadNo: 0 };
  return { isHome: false, board, page: Number(page) || 0, threadNo: Number(thread) || 0 };
}

function boardHash(page = 0) {
  const { board } = currentRoute();
  return page ? `#/${board.id}/page/${page}` : `#/${board.id}`;
}

function threadHash(threadNo: number) {
  return `${boardHash()}/${threadNo}`;
}

function formatTime(time: number) {
  const date = new Date(time);
  const day = String(date.getDate()).padStart(2, "0");
  return `${DAYS[date.getDay()]} ${day} ${MONTHS[date.getMonth()]} ${date.getFullYear()} ${date.toLocaleTimeString("ru")}`;
}

function countReplies(count: number) {
  const form = new Intl.PluralRules("ru").select(count);
  return `${count} ${form === "one" ? "ответ" : form === "few" ? "ответа" : "ответов"}`;
}

function imageUrl(post: Post, index: number) {
  const key = `${post.id}/${index}`;
  if (!imageUrls.has(key)) {
    const image = post.images[index];
    const type = image[0] === 0xff ? "image/jpeg" : "image/webp";
    imageUrls.set(key, URL.createObjectURL(new Blob([image as BlobPart], { type })));
  }
  return imageUrls.get(key)!;
}

function showPost(no: number) {
  document.querySelector(".post.target")?.classList.remove("target");
  const target = document.getElementById(`p${no}`);
  target?.classList.add("target");
  target?.scrollIntoView({ block: "center" });
}

function quotePost(no: number) {
  textField.setRangeText(`>>${no}\n`, textField.selectionStart, textField.selectionEnd, "end");
  textField.focus();
}

function renderText(text: string) {
  const body = element("div", "body");
  text.split("\n").forEach((line, index) => {
    if (index) body.append("\n");
    const isQuote = line.startsWith(">") && !/^>>\d/.test(line);
    const row = element("span", isQuote ? "quote" : "");
    for (const part of line.split(/(>>\d+)/)) {
      const no = part.match(/^>>(\d+)$/)?.[1];
      if (!no) {
        row.append(part);
        continue;
      }
      const reference = link(location.hash || boardHash(), part);
      reference.addEventListener("click", (event) => {
        event.preventDefault();
        showPost(Number(no));
      });
      row.append(reference);
    }
    body.append(row);
  });
  return body;
}

function renderFiles(post: Post) {
  const info = element("span", "filesize", post.images.length > 1 ? "Файлы: " : "Файл: ");
  const thumbs = element("div", "thumbs");
  post.images.forEach((bytes, index) => {
    const name = `${post.no}-${index + 1}.${bytes[0] === 0xff ? "jpg" : "webp"}`;
    const size = element("em", "", `${Math.ceil(bytes.length / 1024)}кб`);
    const image = element("img");
    image.addEventListener("load", () => (size.textContent += `, ${image.naturalWidth}×${image.naturalHeight}`), { once: true });
    image.src = imageUrl(post, index);
    image.alt = name;
    const thumb = element("button", "thumb");
    const fileLink = element("button", "file-link", name);
    for (const toggle of [thumb, fileLink]) {
      toggle.type = "button";
      toggle.addEventListener("click", () => thumb.setAttribute("aria-expanded", String(thumb.ariaExpanded !== "true")));
    }
    thumb.setAttribute("aria-expanded", "false");
    thumb.append(image);
    thumbs.append(thumb);
    info.append(index ? ", " : "", fileLink, " (", size, ")");
  });
  return [info, " ", element("span", "thumbnailmsg", "Показана уменьшенная копия, оригинал по клику."), element("br"), thumbs];
}

function closeSlot() {
  slot?.close();
  slot = null;
}

function toggleSlot(post: Post, scope: string, node: HTMLElement) {
  const isOpen = slot?.postId === post.id;
  closeSlot();
  if (isOpen) return;
  slot = openSlot(post, async (like) => {
    const liked = await client.like(scope, post, like);
    void refresh();
    return liked;
  });
  node.append(slot.node);
}

function findWeakPosts(posts: Post[]) {
  const weakest = [false, true].flatMap((hasImages) => {
    const rivals = posts.filter((post) => post.images.length > 0 === hasImages).sort((a, b) => (a.rank < b.rank ? -1 : 1));
    return rivals.length < (hasImages ? MAX_IMAGE_POSTS : MAX_TEXT_POSTS) ? [] : rivals.slice(-WEAK_POSTS);
  });
  return new Set(weakest.map((post) => post.id));
}

function renderPost(post: Post, op: Post, ordinal: number, isWeak = false) {
  const threadNo = op.no;
  const isOp = ordinal === 1;
  const node = element("article", isOp ? "post" : "post reply");
  node.id = `p${post.no}`;
  const meta = element("div");
  if (post.subject) meta.append(element("span", "title", post.subject), " ");
  if (post.sage) meta.append(element("span", "sage", "sage"), " ");
  meta.append(formatTime(post.time), " ");
  const luckyEnd = String(post.no).match(LUCKY_END)?.[0] || "";
  const number = link(threadHash(threadNo), `#${String(post.no).slice(0, -luckyEnd.length || undefined)}`);
  if (luckyEnd) number.append(element("span", "get", luckyEnd));
  number.className = "reflink";
  const place = element("span", GET.test(String(ordinal)) ? "ordinal get" : "ordinal", `№${ordinal}`);
  place.title = "Номер по порядку в треде";
  meta.append(number, " ", place);
  if (post.isLiked) {
    const power = element("span", "power", `×${Math.round(post.power)}`);
    power.title = "Во сколько раз больше работы вложено, чем в обычный пост";
    meta.append(" ", power);
  }
  if (isWeak) meta.append(" ", element("span", "weak", "на вылет"));
  if (currentRoute().threadNo) {
    const boardId = currentRoute().board.id;
    const mine = element("button", "file-link", isOp ? "Домайнить тред" : "Домайнить");
    mine.type = "button";
    mine.addEventListener("click", () => toggleSlot(post, isOp ? boardId : threadScope(boardId, op.id), node));
    meta.append(" [", mine, "]");
    number.addEventListener("click", (event) => {
      event.preventDefault();
      quotePost(post.no);
    });
  } else if (isOp) {
    meta.append(" [", link(threadHash(threadNo), "Ответ"), "]");
  }
  const files = post.images.length ? renderFiles(post) : [];
  node.append(...(isOp ? [...files, meta] : [meta, ...files]), renderText(post.text));
  if (slot?.postId === post.id) {
    slot.update(post);
    node.append(slot.node);
  }
  return node;
}

function bumpTime(op: Post) {
  const limit = Date.now() + CLOCK_SKEW;
  const times = [op, ...(replies.get(op.id) || []).filter((post) => !post.sage)].map((post) => post.time);
  return Math.max(0, ...times.filter((time) => time <= limit));
}

function renderOmitted(omitted: Post[]) {
  const withImages = omitted.filter((post) => post.images.length).length;
  const images = withImages ? `, из них ${withImages} с изображениями` : "";
  return element("span", "omitted", `Пропущено ${countReplies(omitted.length)}${images}. Нажмите «Ответ», чтобы увидеть тред целиком.`);
}

function renderPages(count: number, current: number) {
  if (count < 2) {
    pages.replaceChildren();
    return;
  }
  const step = (label: string, page: number) => {
    const cell = element("td");
    const go = element("button", "", label);
    go.type = "button";
    go.addEventListener("click", () => (location.hash = boardHash(page)));
    cell.append(page < 0 || page >= count ? label : go);
    return cell;
  };
  const numbers = element("td");
  for (let page = 0; page < count; page++) {
    numbers.append(" [", page === current ? String(page) : link(boardHash(page), String(page)), "] ");
  }
  const row = element("tr");
  row.append(step("Предыдущая", current - 1), numbers, step("Следующая", current + 1));
  const table = element("table");
  table.append(row);
  pages.replaceChildren(table);
}

function renderBoard(board: Board) {
  const weak = findWeakPosts(board.posts);
  const threads = [...board.posts].sort((a, b) => bumpTime(b) - bumpTime(a));
  const count = Math.ceil(threads.length / THREADS_PER_PAGE);
  const page = Math.min(currentRoute().page, Math.max(0, count - 1));
  list.replaceChildren(
    ...threads.slice(page * THREADS_PER_PAGE, (page + 1) * THREADS_PER_PAGE).flatMap((op) => {
      const answers = replies.get(op.id) || [];
      const omitted = answers.slice(0, -PREVIEW_REPLIES);
      return [
        renderPost(op, op, 1, weak.has(op.id)),
        ...(omitted.length ? [renderOmitted(omitted)] : []),
        ...answers.slice(-PREVIEW_REPLIES).map((post, index) => renderPost(post, op, omitted.length + index + 2)),
        element("hr"),
      ];
    }),
  );
  renderPages(count, page);
}

function renderThread(board: Board, op: Post, answers: Post[]) {
  const weak = findWeakPosts(answers);
  list.replaceChildren(renderPost(op, op, 1, findWeakPosts(board.posts).has(op.id)), ...answers.map((post, index) => renderPost(post, op, index + 2, weak.has(post.id))), element("hr"));
}

async function showBoard(boardId: string, isCurrent: () => boolean) {
  const board = await client.load(boardId);
  if (!isCurrent()) return;
  renderBoard(board || { moderation: { version: 0n, cutoff: 0n, removed: [] }, posts: [] });
  setStatus(board?.posts.length ? "" : "Тредов пока нет. Создайте первый.");
  if (!board) return;
  await client.subscribe(boardId, () => void refresh());
  if (!isCurrent()) return;
  const waiting = [...board.posts];
  let failed = 0;
  const loadNext = async () => {
    for (let op = waiting.pop(); op && isCurrent(); op = waiting.pop()) {
      try {
        replies.set(op.id, (await client.load(threadScope(boardId, op.id)))?.posts || []);
      } catch {
        failed++;
      }
    }
  };
  const loading = Promise.all(Array.from({ length: PARALLEL_LOADS }, loadNext)).then(() => true);
  const isLoaded = await Promise.race([loading, new Promise<boolean>((resolve) => setTimeout(resolve, SLOW_LOAD, false))]);
  if (!isCurrent()) return;
  renderBoard(board);
  if (isLoaded && !failed) return;
  if (!isLoaded) {
    if (!sending) setStatus("Часть тредов ещё загружается…");
    await loading;
    if (!isCurrent()) return;
    renderBoard(board);
  }
  if (connected && !sending) setStatus(failed ? `Не загрузились ответы: ${failed} из ${board.posts.length} тредов. Обновите страницу позже.` : "", !!failed);
}

async function showThread(boardId: string, threadNo: number, isCurrent: () => boolean) {
  const board = await client.load(boardId);
  const op = board?.posts.find((post) => post.no === threadNo);
  if (!isCurrent()) return;
  if (!board || !op) {
    list.replaceChildren();
    setStatus("Тред не найден: он удалён или ещё не дошёл до вашей ноды.", true);
    return;
  }
  const scope = threadScope(boardId, op.id);
  const thread = await client.load(scope).catch((error) => {
    if (isCurrent()) renderThread(board, op, replies.get(op.id) || []);
    throw error;
  });
  if (!isCurrent()) return;
  replies.set(op.id, thread?.posts || []);
  renderThread(board, op, thread?.posts || []);
  setStatus(thread?.posts.length ? "" : "Ответов пока нет.");
  if (thread) await client.subscribe(scope, () => void refresh());
}

function renderNav() {
  for (const nav of document.querySelectorAll(".adminbar")) {
    const links = BOARDS.flatMap(({ id, title }, index) => {
      const node = link(`#/${id}`, id);
      node.title = title;
      return index ? [" / ", node] : [node];
    });
    nav.replaceChildren("[", link("#/", "Главная"), "] [", ...links, "]");
  }
  document.querySelector("#boards")!.append(
    ...BOARDS.map(({ id, title, about }) => {
      const item = element("li");
      item.append(link(`#/${id}`, `/${id}/`), ` — ${about || title}`);
      return item;
    }),
  );
}

function renderHeader() {
  const { isHome, board, threadNo } = currentRoute();
  const isLocked = !!board.adult && !isAdult;
  logo.textContent = document.title = isHome ? "Пидвач" : `Пидвач — ${board.title}`;
  back.href = boardHash();
  header.hidden = isHome;
  home.hidden = !isHome;
  gate.hidden = !isLocked;
  form.hidden = isLocked || isHome;
  replyMode.hidden = isLocked || !threadNo;
  sageRow.hidden = !threadNo;
  pages.hidden = isLocked || isHome || !!threadNo;
  return isLocked || isHome;
}

async function refresh() {
  const current = ++visit;
  const { board, threadNo } = currentRoute();
  const isCurrent = () => current === visit;
  client.unsubscribeAll();
  if (renderHeader()) {
    setStatus("");
    return;
  }
  try {
    await (threadNo ? showThread(board.id, threadNo, isCurrent) : showBoard(board.id, isCurrent));
  } catch (error) {
    if (isCurrent() && connected) setStatus(errorText(error), true);
  }
}

async function submit() {
  const { board, threadNo } = currentRoute();
  const boardLink = boardHash();
  const data = new FormData(form);
  const text = String(data.get("text")).trim();
  const files = (data.getAll("images") as File[]).filter((file) => file.size);
  if (files.length) setStatus("Сжимаю картинки…");
  const images = await compressImages(files);
  if (!text && !images.length) throw new Error("Напишите что-нибудь или приложите картинку");
  let scope = board.id;
  if (threadNo) {
    const op = (await client.load(board.id))?.posts.find((post) => post.no === threadNo);
    if (!op) throw new Error("Тред не найден");
    scope = threadScope(board.id, op.id);
  }
  setStatus("Считаю proof-of-work…");
  const post = await client.post(scope, { subject: String(data.get("subject")).trim(), text, sage: !!threadNo && data.has("sage"), images });
  if (!threadNo) await client.send(threadScope(board.id, post.id), encodeDelta(new Uint8Array(), []), false);
  const target = data.get("goto") === "thread" ? `${boardLink}/${threadNo || post.no}` : boardLink;
  form.reset();
  return target;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  sending = true;
  updateButton();
  try {
    const target = await submit();
    if (location.hash === target) await refresh();
    else location.hash = target;
  } catch (error) {
    setStatus(errorText(error), true);
  } finally {
    sending = false;
    updateButton();
  }
});

window.addEventListener("hashchange", () => {
  window.parent.postMessage({ __freenet_shell__: true, type: "hash", hash: location.hash }, "*");
  closeSlot();
  list.replaceChildren();
  pages.replaceChildren();
  setStatus("Загружаю…");
  void refresh();
});

document.querySelector("#retro")!.addEventListener("click", () => toggleFlyingImages(home));

document.querySelector("#adult")!.addEventListener("click", () => {
  isAdult = true;
  setStatus("Загружаю…");
  void refresh();
});

async function connect() {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  try {
    await client.connect(new URL(`${protocol}//${location.host}/v1/contract/command`), () => {
      connected = false;
      updateButton();
      setStatus("Нет связи с нодой Freenet. Переподключаюсь, текст в форме сохранится…", true);
      setTimeout(connect, RECONNECT_DELAY);
    });
  } catch {
    return;
  }
  connected = true;
  updateButton();
  if (!sending) setStatus("Загружаю…");
  await refresh();
}

renderNav();
renderHeader();
updateButton();
void connect();

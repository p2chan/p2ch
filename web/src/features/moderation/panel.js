const PAGE = 50;
const node = document.querySelector("#node");
const reload = document.querySelector("#reload");
const failed = document.querySelector("#failed");
const status = document.querySelector("#status");
const list = document.querySelector("#posts");
const more = document.querySelector("#more");
let posts = [];
let shown = PAGE;

/** Создаёт элемент панели и записывает содержимое как обычный текст. */
function element(tag, className = "", text = "") {
  const item = document.createElement(tag);
  item.className = className;
  item.textContent = text;
  return item;
}

/** Выводит результат команды и переключает подсветку ошибки. */
function setStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle("error", isError);
}

/** Отправляет JSON на локальный сервер панели и передаёт ошибку сервера вызывающему коду. */
async function call(path, body = {}) {
  const response = await fetch(path, {
    method: "POST",
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

/** На время операции блокирует панель и показывает ход работы, результат или ошибку. */
async function run(message, action) {
  document.body.inert = true;
  setStatus(message);
  try {
    setStatus(await action());
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    document.body.inert = false;
  }
}

/** Запрашивает подтверждение и убирает из ленты только записи, об удалении которых сообщил сервер. */
function removePost(post, everywhere) {
  const what = post.isOp ? "тред вместе с ответами" : "ответ";
  const extra = everywhere
    ? " и все копии его картинок на всех досках? Если с такой картинки начат другой тред, он тоже исчезнет."
    : "?";
  if (!confirm(`Удалить ${what} #${post.no}${extra}\nОтменить будет нельзя.`))
    return;
  void run("Удаляю…", async () => {
    try {
      const { removed } = await call("/remove", { id: post.id, everywhere });
      posts = posts.filter((item) => !removed.includes(item.id));
      render();
      return `Удалено постов: ${removed.length}`;
    } catch (error) {
      throw new Error(
        `${error.message} Часть могла удалиться, обновите ленту.`,
      );
    }
  });
}

/** Создаёт кнопку действия модератора и подключает обработчик нажатия. */
function renderAction(label, action) {
  const button = element("button", "", label);
  button.type = "button";
  button.addEventListener("click", action);
  return button;
}

/** Собирает карточку поста с источником, вложениями и доступными действиями модератора. */
function renderPost(post) {
  const card = element("article", "post reply");
  const meta = element("div");
  if (post.isNew) meta.append(element("span", "new", "новый"), " ");
  meta.append(
    post.isOp
      ? `/${post.board}/ тред `
      : `/${post.board}/${post.threadNo} ответ `,
  );
  if (post.subject) meta.append(element("span", "title", post.subject), " ");
  if (post.sage) meta.append(element("span", "sage", "sage"), " ");
  const date = new Date(post.time);
  meta.append(
    Number.isNaN(date.getTime()) ? "дата неверна" : date.toLocaleString("ru"),
    ` #${post.no}`,
  );
  card.append(meta);
  if (post.images) {
    const thumbs = element("div", "thumbs");
    for (let index = 0; index < post.images; index++) {
      const image = element("img");
      image.loading = "lazy";
      image.src = `/image/${post.id}/${index}`;
      image.alt = `Картинка ${index + 1} из поста ${post.no}`;
      const open = element("a", "thumb");
      open.href = image.src;
      open.target = "_blank";
      open.append(image);
      thumbs.append(open);
    }
    card.append(thumbs);
  }
  const actions = element("div", "actions");
  actions.append(
    renderAction(post.isOp ? "Удалить тред" : "Удалить ответ", () =>
      removePost(post, false),
    ),
  );
  if (post.images)
    actions.append(
      " ",
      renderAction("Удалить и запретить картинку везде", () =>
        removePost(post, true),
      ),
    );
  card.append(element("div", "body", post.text), actions);
  return card;
}

/** Отображает открытые страницы ленты и скрывает кнопку подгрузки после последней записи. */
function render() {
  list.replaceChildren(...posts.slice(0, shown).map(renderPost));
  more.hidden = posts.length <= shown;
}

/** Обновляет ленту с первой страницы и показывает состояние ноды и список недоступных разделов. */
function loadFeed() {
  return run("Собираю посты со всех досок…", async () => {
    const feed = await call("/feed");
    posts = feed.posts;
    shown = PAGE;
    node.textContent = feed.isLive
      ? "Живая сеть: удаление увидят все"
      : `Нода на порту ${feed.nodePort}`;
    node.classList.toggle("live", feed.isLive);
    failed.hidden = !feed.failed.length;
    failed.textContent = `Не загрузилось (${feed.failed.length}): ${feed.failed.slice(0, 10).join(", ")}`;
    render();
    const fresh = posts.filter((post) => post.isNew).length;
    return posts.length
      ? `Постов: ${posts.length}, новых: ${fresh}`
      : "Постов нет";
  });
}

reload.addEventListener("click", loadFeed);
more.addEventListener("click", () => {
  shown += PAGE;
  render();
});
void loadFeed();

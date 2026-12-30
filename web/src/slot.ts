import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import LikeWorker from "./like-worker.ts?worker&inline";
import { rankPower } from "./proto.ts";
import type { Post } from "./proto.ts";

const DURATION = 5000;
const REELS = 8;
const RAINBOW = ["#e00", "#f70", "#fc0", "#0a0", "#08f", "#70c"];
const TIERS = [
  { from: 1000, name: "легендарный" },
  { from: 250, name: "эпичный" },
  { from: 50, name: "редкий" },
  { from: 0, name: "обычный" },
];
const FAILS = ["Процессор старался, честно", "Почти... хотя нет, не почти", "Дёрни ещё, я верю"];

const TEMPLATE = `
  <div class="slot-machine">
    <div class="slot-rays" aria-hidden="true"></div>
    <div class="slot-gloom" aria-hidden="true"></div>
    <div class="slot-face" aria-hidden="true"></div>
    <div class="slot-cabinet">
      <div class="slot-lamps" aria-hidden="true">${"<i></i>".repeat(9)}</div>
      <div class="slot-reels" aria-hidden="true">${"<span>?</span>".repeat(REELS)}</div>
      <div class="slot-bar" aria-hidden="true"><i></i><u></u></div>
      <button class="slot-lever" type="button" aria-label="Дёрнуть рычаг">
        <svg width="30" height="88" viewBox="0 0 30 88" aria-hidden="true" stroke="#4a130b" stroke-linejoin="round">
          <path d="M0 74h10v14H0z" fill="#a8481c" stroke-width="3" />
          <path d="M8 78L22 18" stroke-width="10" />
          <path d="M8 78L22 18" stroke="#e9dccb" stroke-width="4" />
          <circle cx="22" cy="12" r="10" fill="#d3271c" stroke-width="3" />
          <circle cx="19" cy="9" r="2.5" fill="#ffb3a6" stroke="none" />
        </svg>
      </button>
    </div>
  </div>
  <div><button class="slot-go file-link" type="button">Крутить</button> <button class="slot-shake file-link" type="button" hidden>Потрясти</button> <span class="slot-time"></span></div>
  <div class="slot-result" aria-live="polite" aria-atomic="true"></div>`;

export interface Slot {
  postId: string;
  node: HTMLElement;
  update: (post: Post) => void;
  close: () => void;
}

function formatPower(power: number) {
  return `×${power < 1 ? power.toFixed(1) : Math.round(power)}`;
}

function barPosition(power: number) {
  return `${Math.max(1, Math.min(98, ((Math.log2(power) + 6) / 20) * 100))}%`;
}

function drawRays(twist: number) {
  const point = (radius: number, angle: number) => {
    const turn = angle + (twist * radius) / 100;
    return `${(Math.cos(turn) * radius).toFixed(1)} ${(Math.sin(turn) * radius).toFixed(1)}`;
  };
  const steps = Array.from({ length: 25 }, (_, index) => index * 4 + 4);
  const count = RAINBOW.length * 2;
  const arms = Array.from({ length: count }, (_, index) => {
    const start = (index / count) * Math.PI * 2;
    const edge = [...steps.map((radius) => point(radius, start)), ...[...steps].reverse().map((radius) => point(radius, start + 0.34))];
    return `<path fill="${RAINBOW[index % RAINBOW.length]}" d="M${edge.join("L")}Z"/>`;
  });
  return `<svg viewBox="-100 -100 200 200">${arms.join("")}</svg>`;
}

function drawGloom() {
  const lines = Array.from({ length: 58 }, (_, index) => ({ x: 3 + index * 6, end: 72 + Math.random() * 14, phase: Math.random() * 6, gap: 10 + Math.random() * 30 }));
  const frame = (shift: number) => {
    const paths = lines.map(({ x, end, phase, gap }) => {
      let path = "";
      for (let y = 0; y < end + 14; y += 2) {
        const isTail = y > end;
        const isGap = isTail ? y % 6 < 3 : Math.floor(y + phase * 9) % Math.floor(gap + 12) < 2;
        const offset = Math.sin(y / 5 + phase + shift) * 1.3 + Math.sin(y / 11 + phase * 2 - shift) * 0.9;
        path += `${!path || isGap ? "M" : "L"}${(x + offset).toFixed(1)} ${y}`;
      }
      return `<path d="${path}"/>`;
    });
    return `<g>${paths.join("")}</g>`;
  };
  return `<svg viewBox="0 0 348 104" preserveAspectRatio="xMidYMin slice">${[0, 2, 4].map(frame).join("")}</svg>`;
}

export function openSlot(post: Post, send: (like: Uint8Array) => Promise<Post>): Slot {
  const node = document.createElement("div");
  node.className = "slot";
  node.innerHTML = TEMPLATE;
  const find = <T extends HTMLElement>(name: string) => node.querySelector<T>(`.slot-${name}`)!;
  const machine = find("machine");
  const rays = find("rays");
  const gloom = find("gloom");
  const face = find("face");
  const reels = [...find("reels").children] as HTMLElement[];
  const [fill, mark] = [...find("bar").children] as HTMLElement[];
  const go = find<HTMLButtonElement>("go");
  const shake = find<HTMLButtonElement>("shake");
  const time = find("time");
  const result = find("result");
  const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;

  let record = post;
  let worker: Worker | null = null;
  let isSending = false;

  const showRecord = () => (mark.style.left = barPosition(record.power));

  const showHash = (best: Uint8Array, last: Uint8Array) => {
    const digits = bytesToHex(best);
    const zeros = digits.match(/^0*/)![0].length;
    const rolling = bytesToHex(last);
    reels.forEach((reel, index) => {
      reel.classList.toggle("lucky", index < zeros);
      reel.textContent = index < zeros ? "0" : rolling[index];
    });
    fill.style.width = barPosition(rankPower(best));
  };

  const stop = () => {
    worker?.terminate();
    worker = null;
    machine.classList.remove("spinning");
    shake.hidden = true;
    time.textContent = "";
  };

  const celebrate = (isLegendary: boolean) => {
    face.dataset.mood = isLegendary ? "legendary" : "win";
    machine.classList.add("won");
    if (isStill) return;
    rays.innerHTML = drawRays(isLegendary ? 3.4 : 0);
    const frames = isLegendary
      ? [
          { transform: "rotate(-1080deg) scale(0)", opacity: 0.2 },
          { transform: "rotate(-300deg) scale(.9)", opacity: 0.5, offset: 0.45 },
          { transform: "rotate(-60deg) scale(1.1)", opacity: 0.45, offset: 0.8 },
          { transform: "rotate(0deg) scale(1.5)", opacity: 0 },
        ]
      : [
          { transform: "scale(0)", opacity: 0.5, "--slot-hole": "0%" },
          { transform: "scale(.9)", opacity: 0.45, "--slot-hole": "10%", offset: 0.4 },
          { transform: "scale(1.4)", opacity: 0, "--slot-hole": "70%" },
        ];
    rays.animate(frames, { duration: isLegendary ? 4500 : 1600, iterations: isLegendary ? 1 : 2, easing: "ease-out" }).onfinish = () => rays.replaceChildren();
  };

  const showFail = (text: string) => {
    face.dataset.mood = "sad";
    gloom.innerHTML = drawGloom();
    result.textContent = text;
    go.textContent = "Ещё раз";
  };

  const showWin = (power: number) => {
    const tier = TIERS.find(({ from }) => power >= from)!;
    const isLegendary = tier === TIERS[0];
    celebrate(isLegendary);
    result.classList.toggle("get", isLegendary);
    result.textContent = `Выпал ${tier.name} хеш! Пост теперь ${formatPower(power)}`;
    go.textContent = "Крутить";
  };

  const finish = async (best: Uint8Array, like: Uint8Array) => {
    stop();
    showHash(best, best);
    if (bytesToHex(best) >= record.rank) {
      const fail = FAILS[Math.floor(Math.random() * FAILS.length)];
      showFail(`${fail}. Вышло ${formatPower(rankPower(best))}, рекорд ${formatPower(record.power)}`);
      return;
    }
    isSending = true;
    time.textContent = "Записываю рекорд…";
    try {
      const liked = await send(like);
      if (liked.rank < record.rank) record = liked;
      showRecord();
      showWin(rankPower(best));
    } catch (error) {
      showFail(error instanceof Error ? error.message : String(error));
    } finally {
      isSending = false;
      time.textContent = "";
    }
  };

  const reset = () => {
    result.textContent = "";
    result.classList.remove("get");
    machine.classList.remove("won");
    rays.replaceChildren();
    gloom.replaceChildren();
  };

  const start = () => {
    if (isSending) return;
    if (worker) {
      stop();
      delete face.dataset.mood;
      go.textContent = "Крутить";
      return;
    }
    reset();
    face.dataset.mood = "think";
    go.textContent = "Стоп";
    shake.hidden = false;
    machine.classList.add("spinning");
    const end = performance.now() + DURATION;
    let shown = 0;
    worker = new LikeWorker();
    worker.onmessage = ({ data: { best, like, last } }) => {
      const now = performance.now();
      if (now >= end) {
        void finish(best, like);
        return;
      }
      time.textContent = `майню… ${Math.ceil((end - now) / 1000)} с`;
      if (isStill && now - shown < 1000) return;
      shown = now;
      showHash(best, last);
    };
    worker.onerror = () => {
      stop();
      showFail("Браузер не дал запустить майнинг");
    };
    worker.postMessage(hexToBytes(post.id));
  };

  go.addEventListener("click", start);
  find("lever").addEventListener("click", () => {
    if (!worker) start();
  });
  shake.addEventListener("click", () => {
    worker?.postMessage("shake");
    if (isStill) return;
    const frames = [0, -9, 8, -7, 6, -3, 0].map((x) => ({ transform: `translateX(${x}px) rotate(${x / 3}deg)` }));
    machine.animate(frames, { duration: 400 });
  });

  if (import.meta.env.DEV) {
    const demo = document.createElement("div");
    demo.className = "slot-time";
    demo.append("Показать сразу: ");
    const outcomes: [string, () => void][] = [
      ["промах", () => showFail("Дёрни ещё, я верю. Вышло ×4")],
      ["удачу", () => showWin(120)],
      ["легендарный", () => showWin(4200)],
    ];
    for (const [name, show] of outcomes) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "file-link";
      button.textContent = name;
      button.addEventListener("click", () => {
        if (worker || isSending) return;
        reset();
        show();
      });
      demo.append(button, " ");
    }
    node.append(demo);
  }

  showRecord();

  return {
    postId: post.id,
    node,
    update: (fresh) => {
      if (fresh.rank < record.rank) record = fresh;
      showRecord();
    },
    close: () => {
      stop();
      node.remove();
    },
  };
}

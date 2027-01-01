import { bytesToHex } from "@noble/hashes/utils.js";
import { Dialogue } from "../dialogue/dialogue.ts";
import { BoardCodec } from "../../../proto.ts";

import { devicePicker } from "./device-picker.ts";
import { TEMPLATE } from "./slot.template.ts";
import { animateRays, animateShake, drawGloom } from "./effects.ts";

const TIERS = [
  { from: 20, name: "легендарный" },
  { from: 5, name: "эпичный" },
  { from: 1, name: "редкий" },
  { from: 0, name: "обычный" },
];

/** Форматирует множитель, сохраняя десятичный знак для значений меньше единицы. */
function formatPower(power: number) {
  return `×${power < 1 ? power.toFixed(1) : Math.round(power)}`;
}

/** Переводит множитель в позицию на логарифмической шкале автомата. */
function barPosition(power: number) {
  return `${Math.max(1, Math.min(98, ((Math.log2(power) + 6) / 20) * 100))}%`;
}

/** Отображает автомат одного поста и передаёт действия пользователя презентеру. */
export class MiningView {
  private readonly events = new AbortController();
  public readonly node;
  private readonly machine;
  private readonly rays;
  private readonly gloom;
  private readonly face;
  private readonly reels;
  private readonly fill: HTMLElement;
  private readonly mark: HTMLElement;
  private readonly go;
  private readonly shake;
  private readonly time;
  private readonly say;
  private readonly result;
  private readonly isStill;
  private readonly device;

  /** Создаёт DOM автомата и селектор устройства до вставки в пост. */
  public constructor() {
    this.node = document.createElement("div");
    this.node.className = "slot";
    this.node.innerHTML = TEMPLATE;
    this.machine = this.find("machine");
    this.rays = this.find("rays");
    this.gloom = this.find("gloom");
    this.face = this.find("face");
    this.reels = [...this.find("reels").children] as HTMLElement[];
    [this.fill, this.mark] = [...this.find("bar").children] as HTMLElement[];
    this.go = this.find<HTMLButtonElement>("go");
    this.shake = this.find<HTMLButtonElement>("shake");
    this.time = this.find("time");
    this.say = this.find("say");
    this.result = this.find("result");
    this.isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.device = devicePicker();
    this.go.before(this.device, " ");
  }

  /** Подключает обработчики кнопок и рычага до вызова destroy. */
  public bind(toggle: () => void, start: () => void, shake: () => void) {
    const { signal } = this.events;
    this.go.addEventListener("click", toggle, { signal });
    this.find("lever").addEventListener("click", start, { signal });
    this.shake.addEventListener(
      "click",
      () => {
        shake();
        this.say.textContent = Dialogue.pick("shake");
        if (this.isStill) return;
        animateShake(this.machine);
      },
      { signal },
    );
  }

  /** Отписывает обработчики и удаляет автомат из поста. */
  public destroy() {
    this.events.abort();
    this.node.remove();
  }

  /** Выбор пользователя — число CPU-воркеров в строке или gpu. */
  public get selectedDevice() {
    return this.device.value;
  }
  /** Указывает, запрошено ли сокращение анимации в настройках системы. */
  public get reducedMotion() {
    return this.isStill;
  }
  /** Выводит прогресс вычисления или состояние отправки. */
  public status(value: string) {
    this.time.textContent = value;
  }
  /** Показывает результат раунда рядом с непревзойдённым рекордом. */
  public missed(power: number, record: number) {
    this.say.textContent = Dialogue.pick("fail");
    this.showFail(`Вышло ${formatPower(power)}, рекорд ${formatPower(record)}`);
  }

  /** Находит обязательный элемент внутри текущего автомата по суффиксу класса slot-. */
  private find<T extends HTMLElement>(name: string) {
    return this.node.querySelector<T>(`.slot-${name}`)!;
  }

  /** Передвигает отметку рекорда на шкале. */
  public showRecord(power: number) {
    this.mark.style.left = barPosition(power);
  }

  /** Фиксирует ведущие нули лучшего результата и обновляет остальные барабаны по последней попытке. */
  public showHash(best: Uint8Array, last: Uint8Array) {
    const digits = bytesToHex(best);
    const zeros = digits.match(/^0*/)![0].length;
    const rolling = bytesToHex(last);
    this.reels.forEach((reel, index) => {
      reel.classList.toggle("lucky", index < zeros);
      reel.textContent = index < zeros ? "0" : rolling[index];
    });
    this.fill.style.width = barPosition(BoardCodec.rankPower(best));
  }

  /** Возвращает выбор устройства и скрывает индикаторы вычислений. */
  public idle() {
    this.device.disabled = false;
    this.machine.classList.remove("spinning");
    this.shake.hidden = true;
    this.time.textContent = "";
  }

  /** Выбирает реакцию персонажа и запускает лучи, если анимация разрешена. */
  private celebrate(isLegendary: boolean) {
    this.face.dataset.mood = isLegendary ? "legendary" : "win";
    this.machine.classList.add("won");
    if (this.isStill) return;
    animateRays(this.rays, isLegendary);
  }

  /** Показывает сообщение о неудаче и предлагает повторить попытку. */
  public showFail(text: string) {
    this.face.dataset.mood = "sad";
    this.gloom.innerHTML = drawGloom();
    this.result.textContent = text;
    this.go.textContent = "Ещё раз";
  }

  /** Выбирает уровень награды, реплику и оформление по удаче, чтобы шансы не зависели от скорости устройства. */
  public showWin(power: number, luck: number) {
    const tier = TIERS.find(({ from }) => luck >= from)!;
    const isLegendary = tier === TIERS[0];
    this.celebrate(isLegendary);
    this.say.textContent = Dialogue.pick(isLegendary ? "legendary" : "win");
    this.result.classList.toggle("get", isLegendary);
    this.result.textContent = `Выпал ${tier.name} хеш! Пост теперь ${formatPower(power)}`;
    this.go.textContent = "Крутить";
  }

  /** Очищает реплику, эффекты и результат предыдущего раунда. */
  private reset() {
    this.say.textContent = "";
    this.result.textContent = "";
    this.result.classList.remove("get");
    this.machine.classList.remove("won");
    this.rays.replaceChildren();
    this.gloom.replaceChildren();
  }

  /** Показывает реплику после ручной остановки. */
  public stopped() {
    delete this.face.dataset.mood;
    this.say.textContent = Dialogue.pick("stop");
    this.go.textContent = "Крутить";
  }

  /** Блокирует выбор устройства и переключает автомат в режим вычислений. */
  public spinning() {
    this.reset();
    this.face.dataset.mood = "think";
    this.go.textContent = "Стоп";
    this.shake.hidden = false;
    this.machine.classList.add("spinning");
    this.device.disabled = true;
    this.time.textContent = "Запуск…";
  }
}

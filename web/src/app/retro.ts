const SIZE = 88;
const FLY_IN_END = 1500;
const SWIRL_END = 4500;
const PI_READY = 6000;
const FADE_START = 9500;
const END = 10000;
const TRAIL = 600;
const TRAIL_STEP = 20;
const WAVE = 45;
// ABGR, порядок байтов ImageData
const STRIPES = [
  0xff0000ff, 0xff0099ff, 0xff00ffff, 0xff00ff33, 0xffff9900, 0xffff3366,
];

const PI = [
  [0, 0.2],
  [0.1, 0.06],
  [0.25, 0.03],
  [0.4, 0.03],
  [0.55, 0.03],
  [0.7, 0.03],
  [0.85, 0.03],
  [1, 0.02],
  [0.33, 0.21],
  [0.32, 0.39],
  [0.3, 0.57],
  [0.27, 0.75],
  [0.19, 0.92],
  [0.68, 0.21],
  [0.68, 0.39],
  [0.68, 0.57],
  [0.69, 0.75],
  [0.76, 0.92],
  [0.92, 0.93],
];

/** Управляет анимацией логотипов, выстраивающихся в знак π на главной странице. */
export class Retro {
  /** Преобразует время в долю перехода от 0 до 1 с плавным началом и концом. */
  private static ease(time: number, from: number, to: number) {
    const part = Math.min(1, Math.max(0, (time - from) / (to - from)));
    return part * part * (3 - 2 * part);
  }

  /** Интерполирует обе координаты между начальной и конечной точками. */
  private static mix(from: number[], to: number[], part: number) {
    return [
      from[0] + (to[0] - from[0]) * part,
      from[1] + (to[1] - from[1]) * part,
    ];
  }

  /** Вычисляет положение логотипа на пути от края окна через вихрь к знаку π. */
  private static place(index: number, time: number, box: number) {
    const along = (index * 0.37) % 1;
    const edge = [
      [-SIZE, along * innerHeight],
      [along * innerWidth, -SIZE],
      [innerWidth + SIZE, along * innerHeight],
      [along * innerWidth, innerHeight + SIZE],
    ][index % 4];
    const angle = time / 450 + (index / PI.length) * Math.PI * 2;
    const radius = 0.3 + 0.08 * Math.sin(time / 600 + index * 2);
    const swirl = [
      innerWidth * (0.5 + radius * Math.cos(angle)),
      innerHeight * (0.5 + radius * Math.sin(angle)),
    ];
    const letter = [
      innerWidth / 2 + (PI[index][0] - 0.5) * box,
      innerHeight / 2 + (PI[index][1] - 0.5) * box,
    ];
    return this.mix(
      this.mix(edge, swirl, this.ease(time, 0, FLY_IN_END)),
      letter,
      this.ease(time, SWIRL_END, PI_READY),
    );
  }

  /** Рисует цветные полосы вдоль последних участков траектории в пиксельном буфере кадра. */
  private static drawTrail(
    frame: ImageData,
    pixel: number,
    index: number,
    time: number,
    box: number,
    width: number,
  ) {
    const colors = new Uint32Array(frame.data.buffer);
    const stripe = width / STRIPES.length;
    const times = Array.from({ length: TRAIL / TRAIL_STEP + 1 }, (_, step) =>
      Math.max(0, time - step * TRAIL_STEP),
    );
    const points = times.map((moment) => this.place(index, moment, box));
    const spine = points.map(([x, y], step) => {
      const [x1, y1] = points[Math.min(points.length - 1, step + 1)];
      const [x2, y2] = points[Math.max(0, step - 1)];
      const length = Math.hypot(x2 - x1, y2 - y1) || 1;
      return [
        x,
        y,
        (y1 - y2) / length,
        (x2 - x1) / length,
        (Math.sin(times[step] / WAVE) * stripe) / 2,
      ];
    });
    for (let step = spine.length - 1; step > 0; step--) {
      const from = spine[step];
      const to = spine[step - 1];
      const count =
        Math.ceil((Math.hypot(to[0] - from[0], to[1] - from[1]) / pixel) * 3) +
        1;
      for (let part = 0; part < count; part++) {
        const [x, y, nx, ny, wave] = from.map(
          (value, key) => value + ((to[key] - value) * part) / count,
        );
        for (let across = 0; across < width; across += pixel / 2) {
          const offset = across - width / 2 + wave;
          const column = Math.floor((x + nx * offset) / pixel);
          const row = Math.floor((y + ny * offset) / pixel);
          if (
            column < 0 ||
            row < 0 ||
            column >= frame.width ||
            row >= frame.height
          )
            continue;
          colors[row * frame.width + column] =
            STRIPES[Math.floor(across / stripe)];
        }
      }
    }
  }

  /** Запускает или убирает анимацию с учётом системной настройки уменьшенного движения. */
  public static toggle(host: HTMLElement) {
    const running = host.querySelector(".flying");
    if (running) {
      running.remove();
      return;
    }
    const layer = document.createElement("div");
    layer.className = "flying";
    layer.ariaHidden = "true";
    const canvas = document.createElement("canvas");
    const pen = canvas.getContext("2d")!;
    const images = PI.map(() => document.createElement("i"));
    layer.append(canvas, ...images);
    host.append(layer);
    const isCalm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    const draw = () => {
      if (!layer.isConnected) return;
      const elapsed = performance.now() - start;
      if (elapsed > END) {
        layer.remove();
        return;
      }
      const time = isCalm ? FADE_START : elapsed;
      const box = Math.min(innerWidth * 0.8, innerHeight * 0.75, 560);
      const scale = Math.min(1, (box * 0.145) / SIZE);
      const width = SIZE * scale * 0.6;
      const pixel = Math.max(2, Math.round(width / STRIPES.length / 2));
      canvas.width = Math.ceil(innerWidth / pixel);
      canvas.height = Math.ceil(innerHeight / pixel);
      canvas.style.width = `${canvas.width * pixel}px`;
      const frame = pen.createImageData(canvas.width, canvas.height);
      images.forEach((image, index) => {
        if (!isCalm) this.drawTrail(frame, pixel, index, time, box, width);
        const [x, y] = this.place(index, time, box);
        image.style.transform = `translate(${x - SIZE / 2}px, ${y - SIZE / 2}px) scale(${scale})`;
      });
      pen.putImageData(frame, 0, 0);
      layer.style.opacity = String(1 - this.ease(elapsed, FADE_START, END));
      requestAnimationFrame(draw);
    };
    draw();
  }
}

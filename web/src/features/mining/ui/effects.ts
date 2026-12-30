const RAINBOW = [
  "var(--slot-ray-red)",
  "var(--slot-ray-orange)",
  "var(--slot-ray-yellow)",
  "var(--slot-ray-green)",
  "var(--slot-ray-blue)",
  "var(--slot-ray-purple)",
];

/** Строит SVG лучей с заданным углом закручивания. */
function drawRays(twist: number) {
  const point = (radius: number, angle: number) => {
    const turn = angle + (twist * radius) / 100;
    return `${(Math.cos(turn) * radius).toFixed(1)} ${(Math.sin(turn) * radius).toFixed(1)}`;
  };
  const steps = Array.from({ length: 25 }, (_, index) => index * 4 + 4);
  const count = RAINBOW.length * 2;
  const arms = Array.from({ length: count }, (_, index) => {
    const start = (index / count) * Math.PI * 2;
    const edge = [
      ...steps.map((radius) => point(radius, start)),
      ...[...steps].reverse().map((radius) => point(radius, start + 0.34)),
    ];
    return `<path fill="${RAINBOW[index % RAINBOW.length]}" d="M${edge.join("L")}Z"/>`;
  });
  return `<svg viewBox="-100 -100 200 200">${arms.join("")}</svg>`;
}

/** Создаёт три кадра штриховки для реакции на неудачу. */
export function drawGloom() {
  const lines = Array.from({ length: 58 }, (_, index) => ({
    x: 3 + index * 6,
    end: 72 + Math.random() * 14,
    phase: Math.random() * 6,
    gap: 10 + Math.random() * 30,
  }));
  const frame = (shift: number) => {
    const paths = lines.map(({ x, end, phase, gap }) => {
      let path = "";
      for (let y = 0; y < end + 14; y += 2) {
        const isTail = y > end;
        const isGap = isTail
          ? y % 6 < 3
          : Math.floor(y + phase * 9) % Math.floor(gap + 12) < 2;
        const offset =
          Math.sin(y / 5 + phase + shift) * 1.3 +
          Math.sin(y / 11 + phase * 2 - shift) * 0.9;
        path += `${!path || isGap ? "M" : "L"}${(x + offset).toFixed(1)} ${y}`;
      }
      return `<path d="${path}"/>`;
    });
    return `<g>${paths.join("")}</g>`;
  };
  return `<svg viewBox="0 0 348 104" preserveAspectRatio="xMidYMin slice">${[0, 2, 4].map(frame).join("")}</svg>`;
}

/** Проигрывает короткое покачивание корпуса автомата. */
export function animateShake(machine: HTMLElement) {
  const frames = [0, -9, 8, -7, 6, -3, 0].map((x) => ({
    transform: `translateX(${x}px) rotate(${x / 3}deg)`,
  }));
  machine.animate(frames, { duration: 400 });
}

/** Выбирает анимацию лучей по уровню выигрыша и удаляет SVG после показа. */
export function animateRays(rays: HTMLElement, isLegendary: boolean) {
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
        {
          transform: "scale(.9)",
          opacity: 0.45,
          "--slot-hole": "10%",
          offset: 0.4,
        },
        { transform: "scale(1.4)", opacity: 0, "--slot-hole": "70%" },
      ];
  rays.animate(frames, {
    duration: isLegendary ? 4500 : 1600,
    iterations: isLegendary ? 1 : 2,
    easing: "ease-out",
  }).onfinish = () => rays.replaceChildren();
}

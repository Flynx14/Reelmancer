// Kurvenfeld: Punkte ziehen, Klick fügt hinzu, Doppelklick entfernt. Die Randpunkte bleiben am Rand.
export function curveEditor(start, { min, max, log = false, evaluate = null, color = '#00c1cd', label, onInput, onEnd }) {
  const canvas = document.createElement('canvas'), W = 288, H = 150, PAD = 9, points = structuredClone(start);
  canvas.className = 'curve'; canvas.width = W * 2; canvas.height = H * 2; canvas.setAttribute('aria-label', label);
  const ctx = canvas.getContext('2d'), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const up = (v) => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min)), down = (u) => (log ? min * (max / min) ** u : min + u * (max - min));
  const toX = (x) => PAD + x * (W - 2 * PAD), toY = (v) => H - PAD - up(clamp(v, min, max)) * (H - 2 * PAD);
  const draw = () => {
    ctx.setTransform(2, 0, 0, 2, 0, 0); ctx.clearRect(0, 0, W, H); ctx.lineWidth = 1; ctx.strokeStyle = '#343337'; ctx.beginPath();
    for (const f of [0.25, 0.5, 0.75]) { ctx.moveTo(toX(f), PAD); ctx.lineTo(toX(f), H - PAD); const y = PAD + f * (H - 2 * PAD); ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); }
    ctx.stroke(); ctx.lineWidth = 2; ctx.strokeStyle = color; ctx.beginPath();
    if (evaluate) for (let i = 0; i <= 100; i++) ctx.lineTo(toX(i / 100), toY(evaluate(points, i / 100))); else for (const [x, v] of points) ctx.lineTo(toX(x), toY(v));
    ctx.stroke(); ctx.fillStyle = '#fafafa';
    for (const [x, v] of points) { ctx.beginPath(); ctx.arc(toX(x), toY(v), 4.5, 0, 7); ctx.fill(); }
  };
  const at = (e) => { const r = canvas.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]; };
  const near = ([x, y]) => points.findIndex((p) => Math.hypot(toX(p[0]) - x, toY(p[1]) - y) < 11);
  const value = ([x, y]) => [clamp((x - PAD) / (W - 2 * PAD), 0, 1), +down(clamp((H - PAD - y) / (H - 2 * PAD), 0, 1)).toFixed(3)];
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    let i = near(at(e)), dirty = false;
    if (e.detail === 2) { // Doppelklick
      if (i > 0 && i < points.length - 1) { points.splice(i, 1); draw(); onInput(structuredClone(points)); onEnd(); }
      return;
    }
    if (i < 0) {
      const p = value(at(e)); if (p[0] < 0.02 || p[0] > 0.98) return;
      i = points.findIndex((q) => q[0] > p[0]); points.splice(i, 0, p); dirty = true; draw(); onInput(structuredClone(points));
    }
    const move = (ev) => {
      const [x, v] = value(at(ev)), last = i === points.length - 1;
      points[i] = [i === 0 ? 0 : last ? 1 : clamp(x, points[i - 1][0] + 0.02, points[i + 1][0] - 0.02), v]; dirty = true; draw(); onInput(structuredClone(points));
    };
    const stop = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', stop); if (dirty) onEnd(); };
    addEventListener('pointermove', move); addEventListener('pointerup', stop);
  });
  draw();
  return canvas;
}

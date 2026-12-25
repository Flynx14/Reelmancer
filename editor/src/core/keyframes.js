// Keyframes: Zeiten sind relativ zum Segmentanfang (Mikrosekunden).
export const ANIMATABLE = ['x', 'y', 'scale', 'rotation', 'opacity', 'volume'];

const EASE = {
  linear: (t) => t,
  hold: (t) => (t < 1 ? 0 : 1),
  'ease-in': (t) => bezier(0.42, 0, 1, 1, t),
  'ease-out': (t) => bezier(0, 0, 0.58, 1, t),
  'ease-in-out': (t) => bezier(0.42, 0, 0.58, 1, t),
};
export const EASINGS = Object.keys(EASE);

/** Kubische Bézierkurve durch (0,0) und (1,1): löst x(u)=t per Bisektion und liefert y(u). */
export function bezier(x1, y1, x2, y2, t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const f = (a, b, u) => 3 * a * u * (1 - u) ** 2 + 3 * b * u * u * (1 - u) + u ** 3;
  let lo = 0, hi = 1, u = t;
  for (let i = 0; i < 30; i++) {
    u = (lo + hi) / 2;
    if (f(x1, x2, u) < t) lo = u; else hi = u;
  }
  return f(y1, y2, u);
}

/** Grundwert einer Eigenschaft ohne Keyframes. */
export function baseValue(seg, prop) {
  return prop === 'opacity' || prop === 'volume' ? seg[prop] : seg.transform[prop];
}

export function valueAt(seg, prop, localTime) {
  const list = seg.keyframes?.[prop];
  if (!list?.length) return baseValue(seg, prop);
  if (localTime <= list[0].time) return list[0].value;
  const last = list[list.length - 1];
  if (localTime >= last.time) return last.value;
  const i = list.findIndex((k) => k.time > localTime);
  const a = list[i - 1], b = list[i];
  return a.value + (b.value - a.value) * EASE[a.ease ?? 'linear']((localTime - a.time) / (b.time - a.time));
}

export function setKeyframe(seg, prop, time, value, ease = 'linear') {
  const list = (seg.keyframes[prop] ??= []);
  const hit = list.find((k) => k.time === time);
  if (hit) Object.assign(hit, { value });
  else { list.push({ time, value, ease }); list.sort((a, b) => a.time - b.time); }
}

export function removeKeyframe(seg, prop, time) {
  const list = (seg.keyframes[prop] ?? []).filter((k) => k.time !== time);
  if (list.length) seg.keyframes[prop] = list; else delete seg.keyframes[prop];
}

/** Teilt alle Kurven an der Schnittstelle und setzt dort auf beiden Seiten den berechneten Wert. */
export function splitKeyframes(seg, at) {
  const left = {}, right = {};
  for (const [prop, list] of Object.entries(seg.keyframes)) {
    const value = valueAt(seg, prop, at);
    const before = list.filter((k) => k.time < at), after = list.filter((k) => k.time > at);
    const ease = before.at(-1)?.ease ?? 'linear';
    left[prop] = [...structuredClone(before), { time: at, value, ease: 'linear' }];
    right[prop] = [{ time: 0, value, ease }, ...after.map((k) => ({ ...k, time: k.time - at }))];
  }
  return [left, right];
}

// Der kostenlose Bilddienst Pollinations: Adresse bauen und Antwort lesen.
const SERVICE = 'https://image.pollinations.ai/prompt/';
/** Ohne Anmeldung sind höchstens 768 × 768 Bildpunkte Fläche erlaubt. */
export const SIZES = { '16:9': [1024, 576], '9:16': [576, 1024], '1:1': [768, 768], '4:3': [880, 660], '4:5': [680, 850] };

export function imageUrl(prompt, format, seed) {
  const [width, height] = SIZES[format] ?? SIZES['16:9'];
  return `${SERVICE}${encodeURIComponent(prompt)}?${new URLSearchParams({ width, height, seed, safe: 'true' })}`;
}
/** Antwort des Dienstes → { data } oder { wait } in Sekunden; alles andere ist ein Fehler mit verständlichem Text. */
export async function readAnswer(r) {
  if (r.status === 402 || r.status === 429) { const s = Number(r.headers.get('retry-after')); return { wait: s > 0 ? Math.min(3600, Math.ceil(s)) : 45 }; }
  if (r.status >= 500) throw new Error('Der Bilddienst ist gerade überlastet. Versuch es in ein paar Minuten noch einmal.');
  if (!r.ok) throw new Error('Der Bilddienst hat diese Beschreibung abgelehnt. Formuliere sie anders.');
  const kind = /^image\/(jpeg|png|webp)/.exec(r.headers.get('content-type') ?? '')?.[1];
  if (!kind || Number(r.headers.get('content-length')) > 30e6) throw new Error('Der Bilddienst hat kein Bild geschickt.');
  return { data: new Uint8Array(await r.arrayBuffer()), extension: kind === 'jpeg' ? 'jpg' : kind };
}

// Liste und Regeln des Soundboards von Myinstants; ohne Zugriff auf Dateien oder Netz.
export const SITE = 'https://www.myinstants.com', LIST = '/en/categories/sound%20effects/us/', WEEK = 7 * 864e5;
const text = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();
export const FILE = /^\/media\/sounds\/[^/\\?#]+\.(mp3|wav|ogg|m4a)$/i;

/** Liest Name, Farbe und Datei jedes Knopfs aus einer Listenseite. */
export function parseBoard(html) {
  return html.split('<div class="instant">').slice(1).map((part) => ({
    file: text(/onclick="play\('([^']+)'/.exec(part)?.[1] ?? ''), name: text(/class="instant-link[^"]*">([^<]*)</.exec(part)?.[1] ?? ''), color: /background-color:\s*(#[0-9a-f]{3,8})/i.exec(part)?.[1] ?? '#ff4f6d',
  })).filter((s) => s.name && FILE.test(s.file));
}
/** Dateiname ohne Zeichen, die im Dateisystem stören. */
export const soundName = (file) => decodeURIComponent(file.slice(file.lastIndexOf('/') + 1)).replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(-80);

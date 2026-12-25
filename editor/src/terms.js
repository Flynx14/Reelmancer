// Nutzungsbedingungen in beiden Sprachen und die Lizenzen der mitgelieferten Bausteine.
// Vor einer Veröffentlichung: PROVIDER ausfüllen und den Text von einer Fachperson prüfen lassen.
export const PROVIDER = { de: '[Name und Anschrift des Anbieters eintragen]', en: '[enter the name and address of the provider]' };
export const TERMS_VERSION = 1;

const DE = (app) => [
  ['1. Worum es geht', `${app} ist ein Programm zum Schneiden von Videos auf deinem eigenen Rechner. Diese Bedingungen gelten zwischen dir und dem Anbieter: ${PROVIDER.de}.`],
  ['2. Was du darfst', `Du darfst ${app} kostenlos installieren und benutzen, privat und beruflich. Die Videos, Bilder und Töne, die du damit erstellst, gehören dir. Der Anbieter erhebt darauf keinen Anspruch.`],
  ['3. Deine Inhalte und fremde Rechte', 'Du bist selbst dafür verantwortlich, was du importierst, bearbeitest und veröffentlichst. Verwende Musik, Filme, Bilder und Stimmen anderer nur, wenn du die nötigen Rechte oder eine Erlaubnis hast. Das gilt auch für Töne aus dem Soundboard: Sie stammen von einer fremden Seite und können geschützt sein.'],
  ['4. Was nicht erlaubt ist', ['Rechtswidrige Inhalte herstellen oder verbreiten', 'Andere Menschen täuschen, bloßstellen oder ohne Zustimmung in Aufnahmen oder KI-Bildern darstellen', 'Schutzmaßnahmen fremder Dienste mit dem Programm umgehen']],
  ['5. KI-Funktionen', 'Untertitel, Freistellen, Stimmentrennung und die lokale Bilderzeugung laufen auf deinem Rechner. Ergebnisse von KI können falsch oder unpassend sein. Prüfe sie, bevor du sie benutzt, und kennzeichne KI-Bilder dort, wo es vorgeschrieben ist.'],
  ['6. Verbindungen ins Internet', 'Geschnitten wird ohne Internet. Eine Verbindung entsteht nur, wenn du eine dieser Funktionen benutzt:', ['Soundboard: lädt Töne von myinstants.com', 'KI-Bilder über das Internet: schickt deine Bildbeschreibung an den gewählten Dienst', 'Gemini: öffnet die Seite des Dienstes in deinem Browser'], 'Für diese Dienste gelten deren eigene Bedingungen und Datenschutzhinweise.'],
  ['7. Verbindung mit Claude', 'Die Verbindung ist ausgeschaltet, bis du sie in den Einstellungen einschaltest. Danach kann Claude dein geöffnetes Projekt lesen und ändern, Mediendateien einlesen und Videos exportieren. Was Claude dabei zu sehen bekommt, zum Beispiel Vorschaubilder, Texte und Dateinamen, wird an den Anbieter von Claude übertragen und dort nach dessen Bedingungen verarbeitet.'],
  ['8. Daten auf deinem Rechner', `${app} legt Projekte, Aufnahmen und Einstellungen auf deinem Rechner ab. Es gibt kein Benutzerkonto, keine Werbung und keine Auswertung deiner Nutzung. Mache von wichtigen Projekten eigene Sicherungskopien.`],
  ['9. Gewährleistung und Haftung', 'Das Programm wird kostenlos und so bereitgestellt, wie es ist. Der Anbieter haftet unbeschränkt bei Vorsatz und grober Fahrlässigkeit sowie bei Verletzung von Leben, Körper oder Gesundheit. Im Übrigen ist die Haftung ausgeschlossen, soweit das Gesetz es zulässt. Zwingende Rechte von Verbrauchern bleiben unberührt.'],
  ['10. Fremde Bausteine', 'Einige Teile stammen aus freien Projekten und stehen unter deren Lizenzen. Die Liste steht unter Einstellungen, Über und Rechtliches.'],
  ['11. Änderungen und Ende', 'Neue Fassungen gelten erst, wenn du ihnen zugestimmt hast. Du kannst die Nutzung jederzeit beenden, indem du das Programm löschst. Deine Projekte bleiben dabei erhalten.'],
  ['12. Recht', 'Es gilt das Recht des Landes, in dem der Anbieter seinen Sitz hat. Schutzvorschriften des Landes, in dem du als Verbraucher lebst, gelten zusätzlich. Ist eine Regel unwirksam, bleiben die übrigen gültig.'],
];
const EN = (app) => [
  ['1. What this is about', `${app} is a program for editing videos on your own computer. These terms apply between you and the provider: ${PROVIDER.en}.`],
  ['2. What you may do', `You may install and use ${app} free of charge, privately and for work. The videos, images and sounds you create with it belong to you. The provider claims no rights to them.`],
  ['3. Your content and the rights of others', 'You are responsible for what you import, edit and publish. Only use music, films, images and voices of others if you have the necessary rights or permission. This also applies to sounds from the soundboard: they come from a third-party site and may be protected.'],
  ['4. What is not allowed', ['Creating or spreading unlawful content', 'Deceiving or humiliating people, or showing them in recordings or AI images without their consent', 'Using the program to get around the protection measures of other services']],
  ['5. AI features', 'Captions, cutouts, voice separation and local image generation run on your computer. AI results can be wrong or unsuitable. Check them before you use them, and label AI images where this is required.'],
  ['6. Connections to the internet', 'Editing works offline. A connection is only made when you use one of these features:', ['Soundboard: loads sounds from myinstants.com', 'AI images over the internet: sends your image description to the service you chose', 'Gemini: opens the website of the service in your browser'], 'These services have their own terms and privacy notices.'],
  ['7. Connection to Claude', 'The connection is off until you switch it on in the settings. After that, Claude can read and change your open project, load media files and export videos. What Claude sees in the process, such as preview images, texts and file names, is sent to the provider of Claude and processed there under its terms.'],
  ['8. Data on your computer', `${app} stores projects, recordings and settings on your computer. There is no user account, no advertising and no tracking of your usage. Keep your own backups of important projects.`],
  ['9. Warranty and liability', 'The program is provided free of charge and as it is. The provider is fully liable for intent and gross negligence and for injury to life, body or health. Otherwise liability is excluded as far as the law allows. Mandatory consumer rights are not affected.'],
  ['10. Third-party components', 'Some parts come from free projects and are covered by their licences. You will find the list under Settings, About and legal.'],
  ['11. Changes and end', 'New versions of these terms only apply once you have agreed to them. You can stop using the program at any time by deleting it. Your projects are kept.'],
  ['12. Law', 'The law of the country in which the provider is based applies. Protective rules of the country where you live as a consumer apply in addition. If one rule is invalid, the others remain valid.'],
];
/** Auf dem Handy fehlen Claude und die lokalen Bilder, und Löschen der App nimmt die Projekte mit. */
const PHONE = [[/auf deinem eigenen Rechner/g, 'auf deinem eigenen Gerät'], [/auf deinem Rechner/g, 'auf deinem Gerät'], [/, Stimmentrennung und die lokale Bilderzeugung/g, ' und Stimmentrennung'], [/Deine Projekte bleiben dabei erhalten\.|Deine Projekte bleiben erhalten\./g, 'Dabei gehen auch die Projekte in der App verloren. Exportierte Videos bleiben in der Galerie.'],
  [/your own computer/g, 'your own device'], [/your computer/g, 'your device'], [/, voice separation and local image generation/g, ' and voice separation'], [/Your projects are kept\./g, 'This also removes the projects inside the app. Exported videos stay in your gallery.']];
const swap = (x) => (Array.isArray(x) ? x.map(swap) : PHONE.reduce((t, [from, to]) => t.replace(from, to), x));
const forPhone = (list) => list.filter(([t]) => !/Claude/.test(t)).map((x, i) => { const [t, ...body] = swap(x); return [t.replace(/^\d+/, i + 1), ...body]; });
const pick = (list) => (globalThis.window?.host?.mobile ? forPhone(list) : list);
export const terms = (h, lang, app) => pick((lang === 'en' ? EN : DE)(app)).flatMap(([title, ...body]) => [h('h4', {}, title), ...body.map((b) => (Array.isArray(b) ? h('ul', {}, ...b.map((x) => h('li', {}, x))) : h('p', {}, b)))]);

export const LICENSES = [
  ['Electron', 'MIT'], ['Chromium, FFmpeg (Electron)', 'BSD, LGPL'], ['Mediabunny', 'MPL-2.0'], ['Transformers.js', 'Apache-2.0'], ['ONNX Runtime', 'MIT'], ['Whisper', 'MIT'], ['MediaPipe Selfie Segmentation', 'Apache-2.0'], ['stable-diffusion.cpp', 'MIT'], ['FLUX.2 klein 4B', 'Apache-2.0'],
];

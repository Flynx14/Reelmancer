// Echtzeit-Vorschau: ein Medienelement je aktivem Segment, eine gemeinsame Uhr.
import { US, projectDuration, segEnd, speedAt, toSourceTime } from '../core/model.js';
import { nestedProject } from '../core/compound.js';
import { drawFrame, gainAt, neededPictures } from './compositor.js';
import { mixOf } from './compound.js';
import { cutoutReady, prepareCutout } from './cutout.js';
import { profileFor, voiceChain } from './audio.js';
import { soundNeeds } from '../core/voice.js';
import { hooks, imageFor, isOffline, urlFor } from './media.js';

const WARMUP = 1.5 * US;

export class Player {
  constructor(canvas, getProject) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.getProject = getProject;
    this.time = 0;
    this.playing = false;
    this.peek = null; // Vorschauachse: zeigt eine andere Stelle, ohne den Abspielkopf zu bewegen
    this.elements = new Map(); // Segment-Id → { el, gain, src }
    this.bitmaps = new Map();
    this.inner = new Map(); // Leinwände der Verbundclips
    this.onTime = () => {};
    this.onState = () => {};
    this.dirty = true;
    hooks.loaded = () => this.refresh();
    const loop = () => { this.#tick(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  play() {
    if (this.playing) return;
    if (this.time >= projectDuration(this.getProject()) - 1000) this.time = 0;
    if (!this.audio) {
      this.audio = new AudioContext();
      this.master = this.audio.createAnalyser(); this.master.fftSize = 1024; this.master.connect(this.audio.destination); this.samples = new Float32Array(1024);
      this.audio.audioWorklet.addModule('/src/engine/denoise-worklet.js').then(() => { this.worklet = true; }, (e) => console.error(e));
    }
    this.audio.resume();
    this.playing = true; this.peek = null;
    this.origin = { wall: performance.now(), time: this.time };
    this.onState(true);
  }
  pause() {
    if (!this.playing) return;
    this.playing = false;
    for (const { el } of this.elements.values()) el.pause();
    this.refresh();
    this.onState(false);
  }
  toggle() { this.playing ? this.pause() : this.play(); }
  seek(t) {
    this.peek = null;
    this.time = Math.max(0, Math.min(Math.round(t), projectDuration(this.getProject())));
    if (this.playing) this.origin = { wall: performance.now(), time: this.time };
    this.refresh();
    this.onTime(this.time);
  }
  refresh() { this.dirty = true; }
  /** Spitzenpegel der Wiedergabe, 0 bis 1. */
  level() { if (!this.playing || !this.master) return 0; this.master.getFloatTimeDomainData(this.samples); return Math.min(1, this.samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0)); }

  #entry(id, seg, material, silent) {
    let e = this.elements.get(id);
    if (e && e.path !== material.path) { this.#drop(id); e = null; }
    if (!e) {
      const el = document.createElement(material.kind === 'audio' || material.compound ? 'audio' : 'video');
      el.src = urlFor(material);
      el.preload = 'auto';
      const again = () => this.refresh();
      el.addEventListener('seeked', again);
      el.addEventListener('loadeddata', again);
      e = { el, path: material.path, gain: null };
      this.elements.set(id, e);
    }
    if (this.audio && !e.gain && material.hasAudio && !silent) {
      e.gain = this.audio.createGain();
      e.source = this.audio.createMediaElementSource(e.el);
      e.gain.connect(this.master);
    }
    // Rauschminderung und Stimmeffekt: Kette neu bauen, wenn sich etwas ändert
    const needs = this.worklet ? soundNeeds(seg) : null, key = `${JSON.stringify(needs)}|${seg.voice}|${seg.studio}|${seg.eq ?? ''}`;
    if (e.source && e.chain !== key) {
      e.chain = key; e.source.disconnect(); e.voice?.output.disconnect();
      const voice = (e.voice = voiceChain(this.audio, seg.voice, 0, seg.eq, seg.studio)); voice.output.connect(e.gain);
      if (!needs) e.source.connect(voice.input);
      else (needs.strength ? profileFor(material) : Promise.resolve(null)).then((profile) => {
        if (e.chain !== key) return;
        e.source.connect(new AudioWorkletNode(this.audio, 'denoise', { outputChannelCount: [2], processorOptions: { profile, ...needs } })).connect(voice.input);
      }).catch((x) => { console.error(x); if (e.chain === key) e.source.connect(voice.input); });
    }
    return e;
  }
  #drop(id) {
    const e = this.elements.get(id);
    if (!e) return;
    e.el.pause(); e.el.removeAttribute('src'); e.el.load(); e.gain?.disconnect();
    this.elements.delete(id);
  }

  #tick() {
    const p = this.getProject();
    if (this.playing) {
      this.time = Math.round(this.origin.time + (performance.now() - this.origin.wall) * 1000);
      const end = projectDuration(p);
      if (this.time >= end) { this.time = end; this.pause(); }
      this.onTime(this.time);
    } else if (!this.dirty) return;
    this.dirty = false;

    const t = Math.min(this.peek ?? this.time, Math.max(0, projectDuration(p) - 1000)); // am Ende das letzte Bild zeigen
    if (!cutoutReady()) prepareCutout(p).then(() => { if (cutoutReady()) this.refresh(); }, () => {});
    const keep = new Set(), frames = this.#sync(p, t, '', { silent: false, rate: 1, reverse: false, running: this.playing }, keep);
    for (const id of [...this.elements.keys()]) if (!keep.has(id)) this.#drop(id);
    for (const id of [...this.inner.keys()]) if (!keep.has(id)) this.inner.delete(id);
    drawFrame(this.ctx, p, t, (s) => frames.get(s.id) ?? null);
  }

  /** Bringt alle Medienelemente auf die Zeit t und sammelt die Bilder ein. Verbundclips laufen denselben Weg eine Ebene tiefer. */
  #sync(p, t, prefix, mode, keep) {
    const pictures = new Set(neededPictures(p, t)), frames = new Map();
    for (const track of p.tracks) for (const s of track.segments) {
      const material = p.materials[s.materialId], id = prefix + s.id;
      if (!material) continue;
      if (material.kind === 'image') { if (pictures.has(s)) frames.set(s.id, this.#still(material)); continue; }
      if (isOffline(material)) continue;
      const audible = !mode.silent && !track.muted && t >= s.start && t < segEnd(s) && material.hasAudio;
      const active = pictures.has(s) || audible;
      const soon = mode.running && s.start > t && s.start - t < WARMUP;
      if (!active && !soon) continue;
      keep.add(id);
      if (material.compound) {
        if (pictures.has(s) || soon) {
          const np = nestedProject(p, material), at = Math.max(0, Math.min(material.duration - 1000, toSourceTime(s, active ? t : s.start)));
          const sub = this.#sync(np, at, `${id}/`, { silent: true, rate: mode.rate * speedAt(s, t), reverse: mode.reverse !== s.reverse, running: mode.running && active }, keep);
          if (pictures.has(s)) {
            const k = Math.min(1, Math.max(this.canvas.width / np.canvas.width, this.canvas.height / np.canvas.height)), w = Math.max(2, Math.round(np.canvas.width * k)), h = Math.max(2, Math.round(np.canvas.height * k));
            let c = this.inner.get(id); if (!c || c.width !== w || c.height !== h) this.inner.set(id, (c = new OffscreenCanvas(w, h)));
            drawFrame(c.getContext('2d'), np, at, (x) => sub.get(x.id) ?? null); frames.set(s.id, c);
          }
        }
        if (mode.silent || !material.hasAudio) continue;
        if (!urlFor(material)) { mixOf(material).then(() => this.refresh(), () => {}); continue; }
      }
      const { el, gain } = this.#entry(id, s, material, mode.silent), backwards = mode.reverse !== s.reverse;
      if (pictures.has(s) && !material.compound && el.readyState >= 2) frames.set(s.id, el);
      const limit = Math.max(0, material.duration / US - 0.03);
      const want = Math.max(0, Math.min(limit, toSourceTime(s, active ? t : s.start) / US));
      if (gain) gain.gain.value = audible ? gainAt(s, t) : 0; else el.muted = true;
      const rate = mode.rate * speedAt(s, t);
      if (mode.running && active && backwards) { // rückwärts: Bild für Bild springen, Ton erst im Export
        if (!el.paused) el.pause();
        if (!el.seeking) el.currentTime = want;
      } else if (mode.running && active && want < limit) {
        el.preservesPitch = s.keepPitch !== false; // wie im Export
        el.playbackRate = Math.max(0.0625, Math.min(16, rate));
        if (el.paused) { if (Math.abs(el.currentTime - want) > 0.05) el.currentTime = want; el.play().catch(() => {}); }
        else if (Math.abs(el.currentTime - want) > 0.2 * Math.max(1, rate) && !el.seeking) el.currentTime = want;
      } else {
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - want) > 0.004 && !el.seeking) el.currentTime = want;
        else if (el.seeking) this.pendingSeek = true;
      }
    }
    return frames;
  }

  #still(material) {
    if (isOffline(material)) return null;
    const hit = this.bitmaps.get(material.path);
    if (hit === undefined) {
      this.bitmaps.set(material.path, null);
      imageFor(material).then((b) => { this.bitmaps.set(material.path, b); this.refresh(); }, () => {});
    }
    return hit ?? null;
  }

  /** Wartet, bis die Vorschau das Bild der aktuellen Zeit zeigt (für Tests und Standbilder). */
  async settled() {
    // Zweimal in Folge bereit: dann ist auch das zuletzt geladene Bild gezeichnet.
    for (let i = 0, ok = 0; i < 200; i++) {
      this.refresh();
      await new Promise((r) => setTimeout(r, 40));
      // Unter Last kommt das nächste Bild später als 40 ms: erst zählen, wenn wirklich gezeichnet wurde
      ok = !this.dirty && [...this.elements.values()].every(({ el }) => !el.seeking && el.readyState >= 2) && ![...this.bitmaps.values()].includes(null) ? ok + 1 : 0;
      if (ok >= 2) return true;
    }
    return false;
  }
}

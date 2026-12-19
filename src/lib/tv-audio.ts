"use client";

/** Som da TV: gongo de 3 notas gerado no navegador (sem arquivo) + voz pt-BR.
 * Navegadores só liberam som depois de um toque na página — exceto Chromium aberto com
 * --autoplay-policy=no-user-gesture-required (mini PC/Raspberry, ver docs/tv-sala-de-espera.md). */

let ctx: AudioContext | null = null;

/** Voz do app da TV (android-tv/): a WebView do Android não tem speechSynthesis. O app
 * chama window.__tvSpoken(id) quando termina de falar. */
type NativeTv = { speak(text: string, id: string): void; stopSpeaking(): void };
const nativeTv = () => (typeof window === "undefined" ? undefined : (window as unknown as { ConectaTV?: NativeTv }).ConectaTV);
const nativeDone = new Map<string, () => void>();
let nativeSeq = 0;

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx ??= new AC();
  return ctx;
}

/** true se o som já pode tocar sem toque na tela. */
export function audioUnlocked(): boolean {
  const a = audio();
  return !!a && a.state === "running";
}

/** Ao abrir: no app e no modo quiosque o navegador libera o som sozinho, mas não no mesmo instante. */
export async function autoUnlockAudio(): Promise<boolean> {
  const a = audio();
  if (!a) return false;
  await Promise.race([a.resume().catch(() => {}), new Promise((r) => setTimeout(r, 1000))]);
  return audioUnlocked();
}

/** Chamar no toque "Ativar som". */
export async function unlockAudio(): Promise<boolean> {
  const a = audio();
  if (!a) return false;
  try {
    await a.resume();
    // Fala vazia destrava a voz no Safari/Chrome do Android.
    if ("speechSynthesis" in window) window.speechSynthesis.speak(new SpeechSynthesisUtterance(""));
  } catch {}
  return a.state === "running";
}

export function playChime(): Promise<void> {
  const a = audio();
  if (!a || a.state !== "running") return Promise.resolve();
  const notes = [784, 659, 523]; // sol, mi, dó
  const start = a.currentTime + 0.05;
  notes.forEach((f, i) => {
    const t = start + i * 0.45;
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = "sine";
    osc.frequency.value = f;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.35, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
    osc.connect(gain).connect(a.destination);
    osc.start(t);
    osc.stop(t + 1.2);
  });
  return new Promise((r) => setTimeout(r, 1700));
}

function ptVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  return voices.find((v) => v.lang === "pt-BR") ?? voices.find((v) => v.lang.startsWith("pt")) ?? null;
}

/** Corta a fala atual (o recado dá lugar à chamada do paciente); speak() resolve pelo onerror. */
export function stopSpeaking(): void {
  nativeTv()?.stopSpeaking();
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}

export function speak(text: string): Promise<void> {
  const native = nativeTv();
  if (native) {
    return new Promise((resolve) => {
      const id = String(++nativeSeq);
      const done = () => {
        nativeDone.delete(id);
        resolve();
      };
      nativeDone.set(id, done);
      (window as unknown as { __tvSpoken: (id: string) => void }).__tvSpoken = (i) => nativeDone.get(i)?.();
      native.speak(text, id);
      setTimeout(done, 15_000);
    });
  }
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return Promise.resolve();
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "pt-BR";
    const v = ptVoice();
    if (v) u.voice = v;
    u.rate = 0.92;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
    // Rede de segurança: algumas TVs nunca disparam onend.
    setTimeout(resolve, 12_000);
  });
}

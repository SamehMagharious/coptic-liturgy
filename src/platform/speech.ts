/**
 * Speech-to-text sources behind one interface, so the locator does not care where words come from.
 *
 *  - "web-speech":       the browser's built-in recognizer (Safari on iPhone, Chrome on Android/desktop).
 *                        Used when the app runs from its own https address.
 *  - "claude-dictation": Claude's dictation capability, used when the app runs as a published Claude page
 *                        (whose sandbox blocks the microphone for the page itself). Chromium only.
 *  - later, "native":    @capgo/capacitor-speech-recognition inside the iOS/Android apps.
 *
 * start() MUST be called synchronously from the user's tap (both browsers require a gesture).
 */
export type MassLang = "ar" | "en";
export type SpeechSourceName = "web-speech" | "claude-dictation";

export interface SpeechHandlers {
  onFinal(text: string): void;
  onPartial(text: string): void;
  /** listening = words may arrive; idle = stopped (reason explains why). */
  onState(state: "starting" | "listening" | "idle", reason?: string): void;
}

export interface SpeechSession {
  stop(): Promise<void>;
}

export interface SpeechSource {
  name: SpeechSourceName;
  start(lang: MassLang, h: SpeechHandlers): Promise<SpeechSession>;
}

const WEB_LANG: Record<MassLang, string> = { ar: "ar-EG", en: "en-US" };

// ------------------------------------------------------------------ web speech
interface SRResultList {
  length: number;
  [i: number]: { isFinal: boolean; 0: { transcript: string } };
}
interface SR {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: SRResultList }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}

function webSpeechCtor(): (new () => SR) | null {
  const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const webSpeech: SpeechSource = {
  name: "web-speech",
  start(lang, h) {
    const Ctor = webSpeechCtor();
    if (!Ctor) return Promise.reject(new Error("unavailable"));
    let wanted = true;
    let failures = 0;
    let rec: SR;
    const make = () => {
      rec = new Ctor();
      rec.lang = WEB_LANG[lang];
      rec.continuous = true;
      rec.interimResults = true;
      rec.onstart = () => h.onState("listening");
      rec.onresult = (e) => {
        failures = 0;
        let partial = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i]!;
          if (r.isFinal) h.onFinal(r[0].transcript);
          else partial += r[0].transcript;
        }
        h.onPartial(partial);
      };
      rec.onerror = (e) => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          wanted = false;
          h.onState("idle", "not_granted");
        } else if (e.error === "language-not-supported") {
          wanted = false;
          h.onState("idle", "unavailable");
        }
        // "no-speech", "network", "aborted": handled by onend's restart
      };
      // Recognizers stop on their own after silence or ~1 minute: keep restarting while wanted.
      rec.onend = () => {
        if (!wanted) return h.onState("idle", "stopped");
        failures++;
        if (failures > 8) {
          wanted = false;
          return h.onState("idle", "upstream_error");
        }
        setTimeout(() => {
          if (!wanted) return;
          try {
            make();
            rec.start();
          } catch {
            wanted = false;
            h.onState("idle", "restart_blocked");
          }
        }, 250);
      };
    };
    h.onState("starting");
    make();
    rec!.start(); // synchronous, inside the user's tap
    return Promise.resolve({
      async stop() {
        wanted = false;
        try {
          rec.stop();
        } catch {
          /* already stopped */
        }
      },
    });
  },
};

// --------------------------------------------------------------- claude dictation
interface Dictation {
  start(o?: { language?: string }): Promise<void>;
  stop(): Promise<void>;
  onPartial(f: (e: { text: string }) => void): () => void;
  onFinal(f: (e: { text: string }) => void): () => void;
  onState(f: (e: { state: string; reason?: string }) => void): () => void;
}

function claudeDictation(d: Dictation): SpeechSource {
  return {
    name: "claude-dictation",
    start(lang, h) {
      const unsub = [
        d.onPartial(({ text }) => h.onPartial(text)),
        d.onFinal(({ text }) => h.onFinal(text)),
        d.onState(({ state, reason }) => {
          if (state === "listening") h.onState("listening");
          else if (state === "starting") h.onState("starting");
          else if (state === "idle") {
            h.onState("idle", reason);
            unsub.forEach((u) => u());
          }
        }),
      ];
      // synchronous call from the tap; the platform asks the viewer once
      return d.start({ language: lang }).then(
        () => ({ stop: () => d.stop() }),
        (err: { code?: string }) => {
          unsub.forEach((u) => u());
          throw new Error(err?.code ?? "upstream_error");
        },
      );
    },
  };
}

// ------------------------------------------------------------------ detection
/** Which source this view can use; resolves null when none (e.g. Claude iPhone app). */
export async function detectSpeechSource(): Promise<SpeechSource | null> {
  const claude = (window as unknown as { claude?: { use(n: string): Promise<unknown> } }).claude;
  if (claude?.use) {
    // Running as a published Claude page: the page itself cannot open the microphone.
    try {
      const d = (await claude.use("dictation")) as Dictation | null;
      return d ? claudeDictation(d) : null;
    } catch {
      return null;
    }
  }
  return webSpeechCtor() ? webSpeech : null;
}

/** Human explanation of why listening ended, for the UI. */
export function reasonText(reason: string | undefined, en: boolean): string | null {
  const m: Record<string, [string, string]> = {
    not_granted: ["Microphone or speech recognition is not allowed. Enable it in Settings → Safari (or your browser).", "الميكروفون أو التعرف على الكلام غير مسموح. فعّله من الإعدادات ← Safari."],
    unavailable: ["Speech recognition is not available for this language here.", "التعرف على الكلام غير متاح لهذه اللغة هنا."],
    restart_blocked: ["Listening paused. Tap the microphone to continue.", "توقف الاستماع. اضغط على الميكروفون للمتابعة."],
    upstream_error: ["Speech recognition stopped working. Check the connection and try again.", "توقف التعرف على الكلام. تحقق من الاتصال وحاول مرة أخرى."],
    rate_limited: ["Too many listening sessions right now. Try again shortly.", "عمليات استماع كثيرة الآن. حاول بعد قليل."],
    hidden: ["Listening stopped because the app went to the background.", "توقف الاستماع لأن التطبيق انتقل إلى الخلفية."],
  };
  const v = reason ? m[reason] : undefined;
  return v ? v[en ? 0 : 1] : null;
}

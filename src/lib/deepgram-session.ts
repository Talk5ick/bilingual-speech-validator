import type { V1Socket } from "@deepgram/sdk/listen/v1";
import type { Deepgram } from "@deepgram/sdk";
import type { LanguageCode, StreamCandidate } from "@/lib/types";

interface TokenResponse {
  accessToken?: string;
  expiresIn?: number;
  error?: string;
}

const LANGUAGES: LanguageCode[] = ["en-US", "ar"];

export interface DualDeepgramCallbacks {
  onCandidate: (candidate: StreamCandidate) => void;
  onConnectionState: (language: LanguageCode, connected: boolean) => void;
  onError: (message: string) => void;
}

function toCandidate(
  language: LanguageCode,
  message: Deepgram.listen.ListenV1Results,
): StreamCandidate | null {
  const alternative = message.channel.alternatives[0];
  if (!alternative?.transcript.trim()) return null;

  return {
    id: `${language}-${message.start}-${message.duration}-${message.is_final ? "final" : "interim"}`,
    language,
    transcript: alternative.transcript,
    transcriptConfidence: alternative.confidence,
    words: alternative.words.map((word) => ({
      word: word.word,
      start: word.start,
      end: word.end,
      confidence: word.confidence,
    })),
    start: message.start,
    duration: message.duration,
    isFinal: message.is_final ?? false,
    speechFinal: message.speech_final ?? false,
  };
}

export class DualDeepgramSession {
  private connections: Partial<Record<LanguageCode, V1Socket>> = {};
  private proxy: WebSocket | null = null;
  private readonly callbacks: DualDeepgramCallbacks;
  private closing = false;

  private constructor(callbacks: DualDeepgramCallbacks) {
    this.callbacks = callbacks;
  }

  static async connect(callbacks: DualDeepgramCallbacks): Promise<DualDeepgramSession> {
    const session = new DualDeepgramSession(callbacks);
    await session.open();
    return session;
  }

  private async open(): Promise<void> {
    const tokenRequest = await fetch("/api/deepgram/token", {
      method: "POST",
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    const token = (await tokenRequest.json()) as TokenResponse;
    if (!tokenRequest.ok || !token.accessToken) {
      if (tokenRequest.status === 403) {
        await this.openLocalProxy();
        return;
      }
      throw new Error(token.error ?? "Could not create a Deepgram session.");
    }

    const { DeepgramClient } = await import("@deepgram/sdk");
    const client = new DeepgramClient({
      accessToken: token.accessToken,
      reconnect: false,
    });

    try {
      const [english, arabic] = await Promise.all([
        client.listen.v1.connect(this.connectionOptions("en-US")),
        client.listen.v1.connect(this.connectionOptions("ar")),
      ]);
      this.connections = { "en-US": english, ar: arabic };
      this.attach("en-US", english);
      this.attach("ar", arabic);
      english.connect();
      arabic.connect();
      await Promise.all([english.waitForOpen(), arabic.waitForOpen()]);
      LANGUAGES.forEach((language) =>
        this.callbacks.onConnectionState(language, true),
      );
    } catch (error) {
      this.closeNow();
      throw error;
    }
  }

  private async openLocalProxy(): Promise<void> {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const proxy = new WebSocket(
      `${protocol}//${window.location.host}/api/deepgram/live`,
    );
    proxy.binaryType = "arraybuffer";
    this.proxy = proxy;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timeout = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        proxy.close();
        reject(new Error("The local Deepgram proxy did not become ready in time."));
      }, 12_000);

      proxy.addEventListener("message", (event: MessageEvent<string>) => {
        try {
          const message = JSON.parse(event.data) as
            | { type: "ready"; languages: LanguageCode[] }
            | {
                type: "result";
                language: LanguageCode;
                payload: Deepgram.listen.ListenV1Results;
              }
            | { type: "error"; message: string };

          if (message.type === "ready") {
            if (!settled) {
              settled = true;
              window.clearTimeout(timeout);
              LANGUAGES.forEach((language) =>
                this.callbacks.onConnectionState(language, true),
              );
              resolve();
            }
            return;
          }
          if (message.type === "result") {
            const candidate = toCandidate(message.language, message.payload);
            if (candidate) this.callbacks.onCandidate(candidate);
            return;
          }
          if (message.type === "error") {
            if (!settled) {
              settled = true;
              window.clearTimeout(timeout);
              reject(new Error(message.message));
            } else if (!this.closing) {
              this.callbacks.onError(message.message);
            }
          }
        } catch {
          if (!this.closing) {
            this.callbacks.onError("The local transcription proxy returned invalid data.");
          }
        }
      });

      proxy.addEventListener("error", () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          reject(
            new Error(
              "The local transcription proxy is unavailable. Start the app with npm run dev.",
            ),
          );
        } else if (!this.closing) {
          this.callbacks.onError("The local transcription proxy encountered an error.");
        }
      });

      proxy.addEventListener("close", () => {
        LANGUAGES.forEach((language) =>
          this.callbacks.onConnectionState(language, false),
        );
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          reject(new Error("The local transcription proxy closed before it was ready."));
        } else if (!this.closing) {
          this.callbacks.onError("The local transcription proxy disconnected.");
        }
      });
    });
  }

  private connectionOptions(language: LanguageCode) {
    return {
      model: "nova-3",
      language,
      encoding: "linear16",
      sample_rate: 16_000,
      channels: 1,
      interim_results: "true",
      endpointing: 300,
      punctuate: "true",
      smart_format: "true",
      reconnectAttempts: 0,
      connectionTimeoutInSeconds: 10,
    };
  }

  private attach(language: LanguageCode, connection: V1Socket): void {
    connection.on("message", (message) => {
      if (message.type !== "Results") return;
      const candidate = toCandidate(language, message);
      if (candidate) this.callbacks.onCandidate(candidate);
    });
    connection.on("close", () => {
      this.callbacks.onConnectionState(language, false);
      if (!this.closing) {
        this.callbacks.onError(
          `${language === "ar" ? "Arabic" : "English"} transcription disconnected. Stop and retry the session.`,
        );
      }
    });
    connection.on("error", () => {
      if (!this.closing) {
        this.callbacks.onError(
          `${language === "ar" ? "Arabic" : "English"} transcription encountered an error.`,
        );
      }
    });
  }

  send(pcm: ArrayBuffer): void {
    if (this.proxy?.readyState === WebSocket.OPEN) {
      this.proxy.send(pcm);
      return;
    }
    const english = this.connections["en-US"];
    const arabic = this.connections.ar;
    if (!english || !arabic) return;
    english.sendMedia(pcm);
    arabic.sendMedia(pcm.slice(0));
  }

  async finish(): Promise<void> {
    this.closing = true;
    if (this.proxy?.readyState === WebSocket.OPEN) {
      this.proxy.send(JSON.stringify({ type: "finish" }));
      await new Promise((resolve) => setTimeout(resolve, 2_100));
      this.proxy.close(1000);
      this.proxy = null;
      LANGUAGES.forEach((language) =>
        this.callbacks.onConnectionState(language, false),
      );
      return;
    }
    for (const connection of Object.values(this.connections)) {
      connection?.sendFinalize({ type: "Finalize" });
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    for (const connection of Object.values(this.connections)) {
      try {
        connection?.sendCloseStream({ type: "CloseStream" });
      } catch {
        connection?.close();
      }
    }
    this.closeNow();
  }

  closeNow(): void {
    this.closing = true;
    this.proxy?.close(1000);
    this.proxy = null;
    for (const connection of Object.values(this.connections)) connection?.close();
    this.connections = {};
    LANGUAGES.forEach((language) =>
      this.callbacks.onConnectionState(language, false),
    );
  }
}

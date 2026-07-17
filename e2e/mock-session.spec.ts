import { expect, test, type Page } from "@playwright/test";
import { generateSpeech } from "../src/lib/speech";
import type { LanguageCode } from "../src/lib/types";

interface MockResult {
  type: "result";
  language: LanguageCode;
  payload: {
    type: "Results";
    channel: {
      alternatives: Array<{
        transcript: string;
        confidence: number;
        words: Array<{ word: string; start: number; end: number; confidence: number }>;
      }>;
    };
    start: number;
    duration: number;
    is_final: boolean;
    speech_final: boolean;
  };
}

function result(
  language: LanguageCode,
  words: readonly string[],
  start: number,
  confidence = 0.96,
): MockResult {
  return {
    type: "result",
    language,
    payload: {
      type: "Results",
      channel: {
        alternatives: [
          {
            transcript: words.join(" "),
            confidence,
            words: words.map((word, index) => ({
              word,
              start: start + index * 0.18,
              end: start + index * 0.18 + 0.15,
              confidence,
            })),
          },
        ],
      },
      start,
      duration: 4,
      is_final: true,
      speech_final: true,
    },
  };
}

async function installBrowserFakes(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Listener = (event: { data?: string }) => void;
    const NativeWebSocket = window.WebSocket;

    class FakeWebSocket {
      static OPEN = 1;
      readyState = FakeWebSocket.OPEN;
      binaryType = "";
      private listeners: Record<string, Listener[]> = {};

      constructor() {
        (window as unknown as { __mizanSocket: FakeWebSocket }).__mizanSocket = this;
        queueMicrotask(() => {
          this.emit("message", {
            data: JSON.stringify({ type: "ready", languages: ["en-US", "ar"] }),
          });
        });
      }

      addEventListener(event: string, listener: Listener): void {
        this.listeners[event] = [...(this.listeners[event] ?? []), listener];
      }

      send(): void {}

      close(): void {
        this.readyState = 3;
        this.emit("close", {});
      }

      emit(event: string, payload: { data?: string }): void {
        this.listeners[event]?.forEach((listener) => listener(payload));
      }
    }

    const node = () => ({ connect() {}, disconnect() {} });
    class FakeAudioContext {
      state = "suspended";
      destination = {};
      audioWorklet = { addModule: async () => undefined };
      createMediaStreamSource() { return node(); }
      createGain() { return { ...node(), gain: { value: 1 } }; }
      async resume() { this.state = "running"; }
      async close() { this.state = "closed"; }
    }
    class FakeAudioWorkletNode {
      port = { onmessage: null, close() {} };
      connect() {}
      disconnect() {}
    }

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => ({
          getTracks: () => [{ stop() {} }],
        }),
      },
    });
    const RoutedWebSocket = new Proxy(NativeWebSocket, {
      construct(Target, argumentsList) {
        if (String(argumentsList[0]).includes("/api/deepgram/live")) {
          return new FakeWebSocket();
        }
        return Reflect.construct(Target, argumentsList);
      },
    });
    Object.defineProperty(window, "WebSocket", {
      configurable: true,
      value: RoutedWebSocket,
    });
    Object.defineProperty(window, "AudioContext", { configurable: true, value: FakeAudioContext });
    Object.defineProperty(window, "AudioWorkletNode", {
      configurable: true,
      value: FakeAudioWorkletNode,
    });
    (window as unknown as { __emitMizanResult: (message: unknown) => void }).__emitMizanResult =
      (message) => {
        const socket = (window as unknown as { __mizanSocket: FakeWebSocket }).__mizanSocket;
        socket.emit("message", { data: JSON.stringify(message) });
      };
  });
}

async function emit(page: Page, message: MockResult): Promise<void> {
  await page.evaluate((payload) => {
    (window as unknown as { __emitMizanResult: (value: unknown) => void })
      .__emitMizanResult(payload);
  }, message);
}

test("follows deterministic English then Arabic final results", async ({ page }) => {
  const speech = generateSpeech(0);
  const english = speech.blocks[0]!.words.map((word) => word.text);
  const arabic = speech.blocks[1]!.words.map((word) => word.text);
  await page.route("**/api/deepgram/token", (route) =>
    route.fulfill({
      status: 403,
      contentType: "application/json",
      body: JSON.stringify({ error: "Member permission required" }),
    }),
  );
  await installBrowserFakes(page);
  await page.goto("/");
  const startButton = page.getByRole("button", { name: "Start reading" });
  await expect(startButton).toBeEnabled();
  await startButton.click();
  await expect(page.getByText("Listening and matching", { exact: true })).toBeVisible();

  await emit(page, result("en-US", english, 0));
  await emit(page, result("ar", ["نص", "غير", "مطابق"], 0, 0.35));
  await expect(page.locator(".speech-word--matched")).toHaveCount(20);
  await expect(page.locator(".decoder-card--selected").getByText("English")).toBeVisible();

  await emit(page, result("ar", arabic, 5));
  await emit(page, result("en-US", ["unrelated", "decoder", "noise"], 5, 0.3));
  await expect(page.locator(".speech-word--matched")).toHaveCount(40);
  await expect(
    page.locator(".decoder-card--selected").getByText("AR", { exact: true }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Finish reading" }).click();
  await expect(page.getByText("Practice report ready", { exact: true })).toBeVisible({
    timeout: 5_000,
  });
  await expect(page.getByText("20%", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("40", { exact: true }).first()).toBeVisible();
});

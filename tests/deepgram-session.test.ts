import { beforeEach, describe, expect, it, vi } from "vitest";
import { DualDeepgramSession } from "@/lib/deepgram-session";

type Handler = (...args: unknown[]) => void;

class FakeSocket {
  handlers: Record<string, Handler> = {};
  connect = vi.fn();
  waitForOpen = vi.fn().mockResolvedValue(undefined);
  sendMedia = vi.fn();
  sendFinalize = vi.fn();
  sendCloseStream = vi.fn();
  close = vi.fn();

  on(event: string, handler: Handler) {
    this.handlers[event] = handler;
  }
}

const mocks = vi.hoisted(() => ({
  connect: vi.fn(),
}));

vi.mock("@deepgram/sdk", () => ({
  DeepgramClient: class {
    listen = { v1: { connect: mocks.connect } };
  },
}));

describe("dual Deepgram session", () => {
  beforeEach(() => {
    mocks.connect.mockReset();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ accessToken: "short-lived-token", expiresIn: 30 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
  });

  it("opens both language streams before reporting ready", async () => {
    const english = new FakeSocket();
    const arabic = new FakeSocket();
    mocks.connect.mockResolvedValueOnce(english).mockResolvedValueOnce(arabic);
    const connectionState = vi.fn();

    const session = await DualDeepgramSession.connect({
      onCandidate: vi.fn(),
      onConnectionState: connectionState,
      onError: vi.fn(),
    });

    expect(mocks.connect).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ language: "en-US", model: "nova-3" }),
    );
    expect(mocks.connect).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ language: "ar", model: "nova-3" }),
    );
    expect(english.waitForOpen).toHaveBeenCalledOnce();
    expect(arabic.waitForOpen).toHaveBeenCalledOnce();
    expect(connectionState).toHaveBeenCalledWith("en-US", true);
    expect(connectionState).toHaveBeenCalledWith("ar", true);
    session.closeNow();
  });

  it("fans identical PCM bytes to both sockets", async () => {
    const english = new FakeSocket();
    const arabic = new FakeSocket();
    mocks.connect.mockResolvedValueOnce(english).mockResolvedValueOnce(arabic);
    const session = await DualDeepgramSession.connect({
      onCandidate: vi.fn(),
      onConnectionState: vi.fn(),
      onError: vi.fn(),
    });
    const pcm = new Uint8Array([4, 8, 15, 16, 23, 42]).buffer;

    session.send(pcm);

    const englishFrame = english.sendMedia.mock.calls[0]![0] as ArrayBuffer;
    const arabicFrame = arabic.sendMedia.mock.calls[0]![0] as ArrayBuffer;
    expect([...new Uint8Array(englishFrame)]).toEqual([...new Uint8Array(arabicFrame)]);
    expect(arabicFrame).not.toBe(englishFrame);
    session.closeNow();
  });

  it("closes both streams if either connection fails", async () => {
    const english = new FakeSocket();
    const arabic = new FakeSocket();
    arabic.waitForOpen.mockRejectedValue(new Error("socket refused"));
    mocks.connect.mockResolvedValueOnce(english).mockResolvedValueOnce(arabic);

    await expect(
      DualDeepgramSession.connect({
        onCandidate: vi.fn(),
        onConnectionState: vi.fn(),
        onError: vi.fn(),
      }),
    ).rejects.toThrow("socket refused");

    expect(english.close).toHaveBeenCalledOnce();
    expect(arabic.close).toHaveBeenCalledOnce();
  });

  it("closes the established pair if either live stream later fails", async () => {
    const english = new FakeSocket();
    const arabic = new FakeSocket();
    mocks.connect.mockResolvedValueOnce(english).mockResolvedValueOnce(arabic);
    const onError = vi.fn();
    await DualDeepgramSession.connect({
      onCandidate: vi.fn(),
      onConnectionState: vi.fn(),
      onError,
    });

    english.handlers.error?.();

    expect(english.close).toHaveBeenCalledOnce();
    expect(arabic.close).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith(
      expect.stringContaining("English transcription encountered an error"),
    );
  });

  it("falls back to the secure local proxy when token grants are forbidden", async () => {
    class FakeProxySocket {
      static OPEN = 1;
      readyState = 1;
      binaryType = "";
      sent: unknown[] = [];
      listeners: Record<string, Handler[]> = {};

      constructor() {
        queueMicrotask(() =>
          this.emit(
            "message",
            { data: JSON.stringify({ type: "ready", languages: ["en-US", "ar"] }) },
          ),
        );
      }

      addEventListener(event: string, handler: Handler) {
        this.listeners[event] = [...(this.listeners[event] ?? []), handler];
      }

      send(data: unknown) {
        this.sent.push(data);
      }

      close() {
        this.readyState = 3;
        this.emit("close", {});
      }

      emit(event: string, payload: unknown) {
        this.listeners[event]?.forEach((handler) => handler(payload));
      }
    }

    vi.stubGlobal("WebSocket", FakeProxySocket);
    vi.stubGlobal("window", {
      location: { protocol: "http:", host: "127.0.0.1:3000" },
      setTimeout,
      clearTimeout,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "Member permission required" }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    const connectionState = vi.fn();
    const session = await DualDeepgramSession.connect({
      onCandidate: vi.fn(),
      onConnectionState: connectionState,
      onError: vi.fn(),
    });

    const proxy = (session as unknown as { proxy: FakeProxySocket }).proxy;
    const frame = new Uint8Array([1, 2, 3]).buffer;
    session.send(frame);

    expect(connectionState).toHaveBeenCalledWith("en-US", true);
    expect(connectionState).toHaveBeenCalledWith("ar", true);
    expect(proxy.sent).toContain(frame);
    session.closeNow();
  });
});

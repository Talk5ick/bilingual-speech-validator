import { beforeEach, describe, expect, it, vi } from "vitest";
import { PcmMicrophone } from "@/lib/audio-capture";

const trackStop = vi.fn();
const resume = vi.fn();
const close = vi.fn();
const addModule = vi.fn();

class FakeNode {
  connect = vi.fn();
  disconnect = vi.fn();
}

class FakeWorkletNode extends FakeNode {
  static latest: FakeWorkletNode | null = null;
  port = { onmessage: null as ((event: { data: unknown }) => void) | null, close: vi.fn() };

  constructor() {
    super();
    FakeWorkletNode.latest = this;
  }
}

class FakeAudioContext {
  state = "running";
  destination = {};
  audioWorklet = { addModule };
  createMediaStreamSource = vi.fn(() => new FakeNode());
  createGain = vi.fn(() => Object.assign(new FakeNode(), { gain: { value: 1 } }));
  resume = resume;
  close = close;
}

describe("PCM microphone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    FakeWorkletNode.latest = null;
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.stubGlobal("AudioWorkletNode", FakeWorkletNode);
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: trackStop }],
        }),
      },
    });
  });

  it("prepares permission before starting audio and releases every resource", async () => {
    const onFrame = vi.fn();
    const microphone = new PcmMicrophone(onFrame);

    await microphone.prepare();
    expect(addModule).toHaveBeenCalledWith("/pcm-worklet.js");
    expect(resume).not.toHaveBeenCalled();

    const frame = { pcm: new ArrayBuffer(4), level: 0.4 };
    FakeWorkletNode.latest?.port.onmessage?.({ data: frame });
    expect(onFrame).toHaveBeenCalledWith(frame);

    await microphone.start();
    expect(resume).toHaveBeenCalledOnce();
    await microphone.stop();
    expect(trackStop).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });
});

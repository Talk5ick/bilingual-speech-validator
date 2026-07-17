export interface MicrophoneFrame {
  pcm: ArrayBuffer;
  level: number;
}

export class PcmMicrophone {
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private worklet: AudioWorkletNode | null = null;
  private silentGain: GainNode | null = null;
  private readonly onFrame: (frame: MicrophoneFrame) => void;

  constructor(onFrame: (frame: MicrophoneFrame) => void) {
    this.onFrame = onFrame;
  }

  async prepare(): Promise<void> {
    if (this.stream) return;

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      this.context = new AudioContext({ latencyHint: "interactive" });
      await this.context.audioWorklet.addModule("/pcm-worklet.js");
      this.source = this.context.createMediaStreamSource(this.stream);
      this.worklet = new AudioWorkletNode(this.context, "pcm-capture-processor", {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
        processorOptions: { targetSampleRate: 16_000 },
      });
      this.silentGain = this.context.createGain();
      this.silentGain.gain.value = 0;
      this.worklet.port.onmessage = (
        event: MessageEvent<{ pcm: ArrayBuffer; level: number }>,
      ) => this.onFrame(event.data);
      this.source.connect(this.worklet);
      this.worklet.connect(this.silentGain);
      this.silentGain.connect(this.context.destination);
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  async start(): Promise<void> {
    if (!this.stream || !this.context) await this.prepare();
    await this.context?.resume();
  }

  async stop(): Promise<void> {
    this.worklet?.port.close();
    this.source?.disconnect();
    this.worklet?.disconnect();
    this.silentGain?.disconnect();
    this.stream?.getTracks().forEach((track) => track.stop());
    if (this.context && this.context.state !== "closed") {
      await this.context.close();
    }
    this.stream = null;
    this.context = null;
    this.source = null;
    this.worklet = null;
    this.silentGain = null;
  }
}

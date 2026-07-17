class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.targetSampleRate = options.processorOptions?.targetSampleRate ?? 16000;
    this.sourcePosition = 0;
  }

  process(inputs, outputs) {
    const input = inputs[0]?.[0];
    const output = outputs[0]?.[0];
    if (output) output.fill(0);
    if (!input || input.length === 0) return true;

    let sumSquares = 0;
    for (let index = 0; index < input.length; index += 1) {
      sumSquares += input[index] * input[index];
    }
    const level = Math.min(1, Math.sqrt(sumSquares / input.length) * 4);

    const ratio = sampleRate / this.targetSampleRate;
    const samples = [];
    while (this.sourcePosition < input.length) {
      const lower = Math.floor(this.sourcePosition);
      const upper = Math.min(input.length - 1, lower + 1);
      const fraction = this.sourcePosition - lower;
      const interpolated = input[lower] + (input[upper] - input[lower]) * fraction;
      samples.push(Math.max(-1, Math.min(1, interpolated)));
      this.sourcePosition += ratio;
    }
    this.sourcePosition -= input.length;

    if (samples.length > 0) {
      const pcm = new Int16Array(samples.length);
      for (let index = 0; index < samples.length; index += 1) {
        const sample = samples[index];
        pcm[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      }
      this.port.postMessage({ pcm: pcm.buffer, level }, [pcm.buffer]);
    }
    return true;
  }
}

registerProcessor("pcm-capture-processor", PcmCaptureProcessor);

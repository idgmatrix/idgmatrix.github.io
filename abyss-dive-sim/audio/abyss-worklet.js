// Real-time AudioWorkletProcessor executing zero-alloc Rust WASM DSP (dsp.wasm)
const PARAM_COUNT = 32;

class AbyssDspWorklet extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.ready = false;
    this.wasm = null;
    this.paramView = null;
    this.outL = null;
    this.outR = null;
    this.teleView = null;

    const opts = options.processorOptions || {};
    this.sharedParams = opts.sabParams ? new Float32Array(opts.sabParams) : null;
    this.sharedTelemetry = opts.sabTelemetry ? new Float32Array(opts.sabTelemetry) : null;
    this.fallbackParams = new Float32Array(PARAM_COUNT);
    this.fallbackParams.set([10, 2, 1525, 0, 0, 0.8, 0.85, 0, 0.35, 900, 0.02, 1]);
    this.frameCounter = 0;

    this.port.onmessage = (ev) => {
      if (ev.data && ev.data.type === 'params' && ev.data.values) {
        this.fallbackParams.set(ev.data.values);
      }
    };

    if (opts.wasmBytes) {
      this._initWasm(opts.wasmBytes);
    }
  }

  async _initWasm(wasmBytes) {
    try {
      const { instance } = await WebAssembly.instantiate(wasmBytes, {});
      this.wasm = instance.exports;
      this.wasm.dsp_init(sampleRate);

      const mem = this.wasm.memory.buffer;
      this.paramView = new Float32Array(mem, this.wasm.get_params_ptr(), PARAM_COUNT);
      this.outL = new Float32Array(mem, this.wasm.get_out_left_ptr(), 256);
      this.outR = new Float32Array(mem, this.wasm.get_out_right_ptr(), 256);
      this.teleView = new Float32Array(mem, this.wasm.get_telemetry_ptr(), 4);
      this.ready = true;
      this.port.postMessage({ type: 'ready' });
    } catch (err) {
      this.port.postMessage({ type: 'error', message: String(err) });
    }
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const chL = output[0];
    const chR = output[1] || output[0];
    const frames = chL.length;

    if (!this.ready || !this.wasm) {
      chL.fill(0);
      if (chR !== chL) chR.fill(0);
      return true;
    }

    const src = this.sharedParams || this.fallbackParams;
    for (let i = 0; i < PARAM_COUNT; i++) {
      this.paramView[i] = src[i];
    }

    this.wasm.dsp_process(frames);

    for (let i = 0; i < frames; i++) {
      chL[i] = this.outL[i];
      if (chR !== chL) chR[i] = this.outR[i];
    }

    if (this.sharedTelemetry) {
      this.sharedTelemetry[0] = this.teleView[0];
      this.sharedTelemetry[1] = this.teleView[1];
      this.sharedTelemetry[2] = this.teleView[2];
      this.sharedTelemetry[3] = this.teleView[3];
    } else if ((++this.frameCounter & 7) === 0) {
      this.port.postMessage({
        type: 'telemetry',
        rmsL: this.teleView[0],
        rmsR: this.teleView[1],
        sub: this.teleView[2],
        whale: this.teleView[3],
      });
    }

    return true;
  }
}

registerProcessor('abyss-dsp-worklet', AbyssDspWorklet);

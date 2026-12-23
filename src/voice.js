// Runs in its own process so speech generation never freezes the animation.
// Kokoro runs locally; the model is downloaded once into ./models.
let ready;
let generation = 0;
let queue = Promise.resolve();
const post = (m) => process.parentPort.postMessage(m);

async function load() {
  const { env, StyleTextToSpeech2Model, AutoTokenizer } = await import('@huggingface/transformers');
  env.cacheDir = process.argv[2];
  const { KokoroTTS, TextSplitterStream } = await import('kokoro-js');
  let last = -1;
  const id = 'onnx-community/Kokoro-82M-v1.0-ONNX';
  // Built by hand to set the thread count. Full precision on 6 threads is over
  // three times faster than q8 here.
  const model = await StyleTextToSpeech2Model.from_pretrained(id, {
    dtype: 'fp32', device: 'cpu', session_options: { intraOpNumThreads: 6 },
    progress_callback: (p) => {
      if (p.status !== 'progress' || !/onnx$/.test(p.file)) return;
      const pct = Math.floor(p.progress);
      if (pct !== last) post({ type: 'loading', percent: (last = pct) });
    },
  });
  const tts = new KokoroTTS(model, await AutoTokenizer.from_pretrained(id));
  await tts.generate('Warm up.', { voice: 'af_bella' });
  post({ type: 'ready' });
  return { tts, TextSplitterStream };
}

// Kokoro pads clips with about half a second of silence at each end.
function trim(samples, rate) {
  let a = 0, b = samples.length - 1;
  while (a < b && Math.abs(samples[a]) < .01) a++;
  while (b > a && Math.abs(samples[b]) < .01) b--;
  return samples.slice(Math.max(0, a - rate * .04), Math.min(samples.length, b + rate * .2));
}

async function speak({ id, text, voice }, gen) {
  if (gen !== generation) return;
  try {
    const { tts, TextSplitterStream } = await ready;
    // Given a plain string, kokoro-js never closes its stream and hangs.
    const input = new TextSplitterStream();
    input.push(text);
    input.close();
    for await (const part of tts.stream(input, { voice })) {
      if (gen !== generation) return;
      post({ type: 'audio', id, samples: trim(part.audio.audio, part.audio.sampling_rate), rate: part.audio.sampling_rate, phonemes: part.phonemes });
    }
    post({ type: 'end', id });
  } catch (err) {
    console.error('Speech failed:', err.message);
    post({ type: 'error', id });
  }
}

process.parentPort.on('message', ({ data }) => {
  if (data.type === 'cancel') { generation++; return; }
  const gen = generation;
  queue = queue.then(() => speak(data, gen));
});

ready = load();
ready.catch((err) => { console.error('Voice model failed to load:', err.message); post({ type: 'failed', error: err.message }); });

// Speech recognition in its own process. Whisper runs locally: audio never
// leaves this PC. Full precision is faster than q8 on this kind of CPU.
const post = (m) => process.parentPort.postMessage(m);
let ready;

async function load() {
  const { env, pipeline } = await import('@huggingface/transformers');
  env.cacheDir = process.argv[2];
  let last = -1;
  const whisper = await pipeline('automatic-speech-recognition', 'onnx-community/whisper-base', {
    dtype: 'fp32', device: 'cpu', session_options: { intraOpNumThreads: 6 },
    progress_callback: (p) => {
      if (p.status !== 'progress' || !/encoder.*onnx$/.test(p.file)) return;
      const pct = Math.floor(p.progress);
      if (pct !== last) post({ type: 'loading', percent: (last = pct) });
    },
  });
  await whisper(new Float32Array(16000), { language: 'en' }); // the first run is slow; get it out of the way
  return whisper;
}

const start = () => (ready ||= load().catch((err) => { ready = null; throw err; }));
start().catch((err) => console.error('Hearing model failed to load:', err.message));

process.parentPort.on('message', async ({ data }) => {
  try {
    const whisper = await start();
    const { text } = await whisper(data.samples, { language: 'en', task: 'transcribe', chunk_length_s: 30 });
    // Whisper labels noise as [BLANK_AUDIO], (music) and so on.
    post({ type: 'heard', id: data.id, text: text.replace(/\[[^\]]*\]|\([^)]*\)/g, '').trim() });
  } catch (err) {
    console.error('Listening failed:', err.message);
    post({ type: 'error', id: data.id });
  }
});

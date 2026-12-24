// Records one spoken question and stops by itself when you stop talking.
const Mic = (() => {
  let session = null;

  async function toSamples(blob) { // mono 16 kHz, which is what Whisper expects
    const ctx = new AudioContext({ sampleRate: 16000 });
    try { return (await ctx.decodeAudioData(await blob.arrayBuffer())).getChannelData(0); } finally { ctx.close(); }
  }

  // Resolves to samples, or null if cancelled or nothing was said.
  async function listen(onLevel) {
    cancel();
    const me = session = { cancelled: false, finish: () => {} };
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const ctx = new AudioContext();
    try {
      if (me.cancelled) return null;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const wave = new Float32Array(analyser.fftSize);
      const recorder = new MediaRecorder(stream);
      const chunks = [];
      recorder.ondataavailable = (e) => chunks.push(e.data);
      const stopped = new Promise((r) => { recorder.onstop = r; });
      recorder.start();

      const spoke = await new Promise((resolve) => {
        const began = performance.now();
        let floor = .01, loud = 0, voiced = 0, lastVoice = 0;
        const timer = setInterval(() => {
          analyser.getFloatTimeDomainData(wave);
          const level = Math.sqrt(wave.reduce((s, v) => s + v * v, 0) / wave.length);
          const now = performance.now();
          // Follow the room's background noise: down fast, up slowly.
          floor += (level - floor) * (level < floor ? .3 : .004);
          loud = level > loud ? loud + (level - loud) * .3 : loud * .985; // fades fast: Windows makes the first word much louder than the rest
          // After the first words, only sound near the speaker's own loudness counts.
          if (level > Math.max(.008, floor * 2.5, voiced >= 4 ? loud * .3 : 0)) { voiced++; lastVoice = now; }
          onLevel(Math.min(1, level * 10));
          const talking = voiced >= 4;
          if (talking && now - lastVoice > 800) end(true);
          else if (!talking && now - began > 8000) end(false);
          else if (now - began > 20000) end(talking);
        }, 50);
        const end = (value) => { clearInterval(timer); resolve(value); };
        me.finish = (keep) => end(keep);
      });
      recorder.stop();
      await stopped;
      if (me.cancelled || !spoke) return null;
      return await toSamples(new Blob(chunks, { type: recorder.mimeType }));
    } finally {
      stream.getTracks().forEach((t) => t.stop()); // turns the Windows mic indicator off
      ctx.close();
      if (session === me) session = null;
    }
  }

  function cancel() {
    if (!session) return;
    session.cancelled = true;
    session.finish(false);
    session = null;
  }

  return { listen, cancel, done: () => session?.finish(true), get active() { return Boolean(session); } };
})();

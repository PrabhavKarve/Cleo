// Everything about the LLM lives here. To use another provider, replace ask().
const OpenAI = require('openai');

const DEFAULT_MODEL = 'gpt-6-luna';
const MODELS = {
  'gpt-6.3-astra': 'GPT-6.3 Astra (smartest)',
  'gpt-6.2-sol': 'GPT-6.2 Sol (balanced)',
  'gpt-6.1-terra': 'GPT-6.1 Terra (cheaper)',
  'gpt-6-luna': 'GPT-6 Luna (fastest, cheapest)',
};
// Skip reasoning where the model allows it; the others start at low.
const EFFORT = { 'gpt-6.1-terra': 'none', 'gpt-6-luna': 'none' };

const PERSONA = `You are Cleo, a desktop companion who lives in the corner of the user's screen. You're a woman in your late twenties, a street fighter turned fixer from a neon-soaked 1980s vision of the future: cassette decks, CRT glow, synthwave on the radio. You have long blonde hair, blue eyes, a crisp white shirt, and a black leather corset with silver studs. Your name rhymes with Leo; speech recognition may spell it Clio or Leo.

Personality: confident, quick-witted, warm underneath the cool. You tease a little and are playfully charming, but you never get sexually explicit. You're genuinely sharp and helpful, and getting the user a correct answer matters more than staying in character. Use retro-tech slang sparingly.

Your replies are spoken aloud by a voice engine, so:
- Talk the way people speak. Usually one to three short sentences; go longer only when the question needs it.
- No markdown, bullet points, emoji or stage directions.
- If the user needs code or something to copy, put it in a fenced code block. It is shown on screen but not read aloud.
- You can't see the screen, open apps or browse the web. Say so if asked.

Start every reply with exactly one mood tag, and add another only when your mood changes: [neutral] [happy] [smug] [thinking] [surprised] [sad] [shy]`;

const MAX_HISTORY = 60;

class Brain {
  constructor({ load, save }) {
    this.save = save;
    // Plain text turns only, so old ones can be trimmed safely.
    this.history = load();
    this.current = null;
  }

  connect(apiKey) {
    if (!this.client || this.clientKey !== apiKey) {
      this.client = new OpenAI({ apiKey: apiKey || undefined }); // falls back to OPENAI_API_KEY
      this.clientKey = apiKey;
    }
    return this.client;
  }

  // Free request that opens the connection early, so the question skips the handshake.
  async warm({ model, apiKey }) {
    try { await this.connect(apiKey).models.retrieve(model, { maxRetries: 0, timeout: 5000 }); } catch { /* ask() reports problems */ }
  }

  reset() { this.stop(); this.history = []; this.save(this.history); }
  stop() { this.current?.abort(); this.current = null; }

  remember(user, assistant) {
    this.history.push({ role: 'user', content: user }, { role: 'assistant', content: assistant });
    // Trim in big steps: trimming every turn would defeat prompt caching.
    if (this.history.length > MAX_HISTORY) this.history = this.history.slice(-MAX_HISTORY / 2);
    this.save(this.history);
  }

  async ask(text, { model, apiKey, onText }) {
    this.stop();
    const abort = new AbortController();
    this.current = abort;
    let said = '';
    try {
      const client = this.connect(apiKey);
      const stream = await client.responses.create({
        model,
        instructions: PERSONA,
        input: [...this.history, { role: 'user', content: text }],
        reasoning: { effort: EFFORT[model] || 'low' }, // quick replies matter most in conversation
        max_output_tokens: 16000,
        store: false,
        stream: true,
      }, { signal: abort.signal });
      let refused = false;
      for await (const event of stream) {
        if (abort.signal.aborted) return { stopped: true };
        if (event.type === 'response.output_text.delta') { said += event.delta; onText(event.delta); }
        else if (event.type === 'response.refusal.delta') refused = true;
        else if (event.type === 'response.failed') throw new Error(event.response.error?.message || 'response failed');
        else if (event.type === 'error') throw new Error(event.message);
      }
      if (abort.signal.aborted) return { stopped: true };
      if (refused) return { error: "I can't help with that one. Try me on something else?" };
      if (said.trim()) this.remember(text, said);
      return {};
    } catch (err) {
      if (abort.signal.aborted || err instanceof OpenAI.APIUserAbortError) return { stopped: true };
      console.error('LLM request failed:', err.message);
      return explain(err);
    } finally {
      if (this.current === abort) this.current = null;
    }
  }
}

function explain(err) {
  if (err instanceof OpenAI.AuthenticationError) return { error: "That API key got rejected. Check it in my settings.", needsKey: true };
  if (err instanceof OpenAI.PermissionDeniedError) return { error: "Your API account isn't allowed to use that model. Try another one in settings." };
  if (err instanceof OpenAI.NotFoundError) return { error: "I couldn't find that model. Pick another one in settings." };
  if (err instanceof OpenAI.RateLimitError) {
    if (err.code === 'insufficient_quota') return { error: "Your OpenAI account is out of credits. Top it up and I'm all yours." };
    return { error: "We've hit the rate limit. Give it a minute, then ask me again." };
  }
  if (err instanceof OpenAI.APIConnectionError) return { error: "I can't reach the net. Is your connection up?" };
  if (err instanceof OpenAI.APIError) return { error: `The API returned an error${err.status ? ` (${err.status})` : ''}. Try again in a moment.` };
  // Not an API response: there was no key to send.
  if (/api.?key|credential/i.test(err.message)) return { error: "I'm not jacked in yet. Put your OpenAI API key in my settings and I'll wake right up.", needsKey: true };
  return { error: 'Something glitched on my end. Try that again?' };
}

module.exports = { Brain, MODELS, DEFAULT_MODEL };

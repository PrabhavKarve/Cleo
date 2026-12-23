# Cleo

A retro-cyberpunk desktop companion for Windows. Double-click `Start Cleo.cmd` (or run `npm start`).

- **Ctrl+Shift+Space** or the mic button to speak; she stops listening when you do. The keyboard icon (or just typing while she has focus) slides out a text box. **Esc** stops her. Drag her to move her.
- Tray icon: show/hide, size, settings, back to corner, start with Windows, forget the conversation, quit.
- She uses OpenAI. The key is read from `OPENAI_API_KEY` in a `.env` file in this folder or the one above. A key entered under the gear icon takes priority and is stored encrypted.

| File | What it does |
|---|---|
| `src/brain.js` | LLM calls, personality prompt, conversation memory |
| `src/voice.js` | Local Kokoro speech (model cached in `models/`) |
| `src/ears.js`, `ui/mic.js` | Local Whisper speech recognition and recording |
| `src/main.js` | Window, tray, hotkey, settings |
| `ui/character.js` | Animates her portrait, `ui/cleo.png` |
| `ui/speech.js` | Playback and lip sync |
| `ui/app.js` | Speech bubble, input, settings panel |

Conversation history and settings are stored in `%APPDATA%\cleo`.

The artwork (`ui/cleo.png`, 1024x940, and `ui/tray.png`, 32x32) is not included in this repository. Add both files before starting.

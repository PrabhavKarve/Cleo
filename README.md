# Cleo

A retro-cyberpunk desktop companion for Windows. Double-click `Start Cleo.cmd` (or run `npm start`).

- Select **Settings → Character → Jinx** or **Vexa** and save to switch characters. All three characters share conversation history, voice, settings and actions. Say “Hey Jinx” or “Hey Vexa” when that character is selected. Cleo is the default. Jinx uses `ui/jinx.png` with Cleo’s animation frames. Vexa uses the complete `ui/vexa.jpeg` portrait with her arms at her sides. Her glasses setting is separate and defaults to off.
- **Ctrl+Shift+Space** or the mic button to speak; she stops listening when you do. The keyboard icon (or just typing while she has focus) slides out a text box. **Esc** stops her. Drag her to move her.
- Tray icon: show/hide, size, settings, back to corner, start with Windows, forget the conversation, restart, quit. Restart and Stop are also at the bottom of the settings.
- She uses OpenAI. The key is read from `OPENAI_API_KEY` in a `.env` file in this folder or the one above. A key entered under the gear icon takes priority and is stored encrypted.

| File | What it does |
|---|---|
| `src/brain.js` | LLM calls, personality prompt, conversation memory |
| `src/tools/` | What she can do. `index.js` runs tools and asks permission; `files.js` looks around and opens files; `folders.js` keeps a list of every folder so they are found at once; `explorer.js` moves the File Explorer window already on screen; `windows.js` knows the front window and closes or switches windows; `system.js` takes screenshots, starts Chrome, Notepad or Word, and closes everything or shuts down |
| `src/voice.js` | Local Kokoro speech (model cached in `models/`) |
| `src/ears.js`, `ui/mic.js` | Local Whisper speech recognition and recording |
| `src/main.js` | Window, tray, hotkey, settings |
| `ui/character.js` | Animates her portrait, `ui/cleo.png` |
| `ui/speech.js` | Playback and lip sync |
| `ui/app.js` | Speech bubble, input, settings panel |

Conversation history, settings and `activity.log` (everything she did) are stored in `%APPDATA%\cleo`.

She can look through every drive, but only at names, sizes and dates, never inside files. Windows and app folders come last in searches. `places` in `settings.json` are the drives or folders she searches first. She asks before opening any file type that could run code, before closing browsers, terminals and code editors, and before closing everything or shutting down. Shutting down saves Word, Excel and PowerPoint files first (untitled ones go to `Documents\Saved by Cleo`), never forces an app to close, and can be cancelled during a 20-second countdown. The app and title of the front window go to the AI with each question. Say "Hey Cleo" or "Cleo" to talk without clicking. Her name is recognised on this PC; turn it off in the tray menu or settings. Run the tests with `npm test`.

The artwork (`ui/cleo.png`, 1024x940, and `ui/tray.png`, 32x32) is not included in this repository. Add both files before starting.

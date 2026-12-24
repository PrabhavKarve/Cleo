// Talks to Windows about open windows, and to the File Explorer window already on screen.
const { spawn } = require('child_process');
const path = require('path');

class Explorer {
  constructor() { this.waiting = []; this.start(); }

  // One helper stays running: starting PowerShell for each request would take a second.
  start() {
    const child = this.child = spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'explorer.ps1')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let buffer = '';
    child.stdout.setEncoding('ascii').on('data', (d) => {
      buffer += d;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop();
      for (const l of lines) {
        let answer = null;
        try { answer = JSON.parse(Buffer.from(l, 'base64').toString('utf8')); } catch { /* treated as no answer */ }
        this.waiting.shift()?.(answer);
      }
    });
    child.stdin.on('error', () => {});
    const gone = () => { if (this.child !== child) return; this.child = null; for (const w of this.waiting.splice(0)) w(null); };
    child.on('error', gone).on('exit', gone);
  }

  request(body, ms) {
    if (!this.child) this.start();
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), ms);
      this.waiting.push((a) => { clearTimeout(timer); resolve(a); });
      const json = JSON.stringify(body).replace(/[^\x20-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
      this.child.stdin.write(json + '\n');
    });
  }

  // Folder shown in the front Explorer window, or null.
  async where() { const a = await this.request({}, 1500); return a?.found ? a.path : null; }
  // Moves that window. False if there is none, so the caller can open one.
  async go(folder) { return Boolean((await this.request({ go: folder }, 4000))?.found); }
  // Every normal window except Cleo's own, front to back. Null if Windows didn't answer.
  async list() { return (await this.request({ list: true, skip: process.pid }, 1500))?.windows ?? null; }
  // Is any other window covering this one?
  above(hwnd) { return this.request({ above: hwnd }, 1500); }
  act(hwnd, pid, act) { return this.request({ act, hwnd, pid }, 2000); }
  close() { const c = this.child; this.child = null; c?.stdin.end(); }
}

module.exports = { Explorer };

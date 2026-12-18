"""Voice recorder and voice race for Etched. Run `python3 server.py`, then open
http://127.0.0.1:8766       to record. Saves 1-second 16 kHz mono WAV clips in ../voice_data/<word>/.
http://127.0.0.1:8766/race     to drive with your voice, in Nepali or English.
http://127.0.0.1:8766/digits   to draw a digit and watch the first circuit read it.
Nothing leaves this computer."""
import io, json, re, sys, wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent / "voice_data"
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8766
WORDS = ["baya", "dahine", "daya", "chito", "susto", "nothing"]   # keep in step with WORDS in index.html
ENGLISH, ENGLISH_DATA = ["left", "right", "speed", "slow", "nothing"], HERE.parent / "voice_data_en"
NAME = r"/([a-z0-9-]{1,40}(?:_[a-z0-9-]{1,40}){3}\.wav)"
CLIP = re.compile(r"/clip/(%s)" % "|".join(WORDS) + NAME)
ENGLISH_CLIP = re.compile(r"/en/clip/(%s)" % "|".join(ENGLISH) + NAME)                  # these can be played, never changed

HTML, JS = "text/html; charset=utf-8", "text/javascript; charset=utf-8"
PAGES = {"/": ("recorder/index.html", HTML), "/listen.js": ("recorder/listen.js", JS), "/race": ("voice/index.html", HTML), "/track.js": ("voice/track.js", JS), "/sound.js": ("voice/sound.js", JS),
         "/circuit.js": ("voice/circuit.js", JS), "/race.js": ("voice/race.js", JS), "/voice_data.js": ("voice/voice_data.js", JS),
         "/schematic.js": ("viewer/schematic.js", JS), "/network3d.js": ("viewer/network3d.js", JS),
         "/digits": ("viewer/index.html", HTML), "/circuit_data.js": ("viewer/circuit_data.js", JS), "/shared.js": ("viewer/shared.js", JS), "/shared.css": ("viewer/shared.css", "text/css; charset=utf-8")}   # only these files can be read, nothing else in the folder
PAGES |= {f"/en{path}": page for path, page in PAGES.items() if path != "/"} | {"/en/voice_data.js": ("voice/voice_data_en.js", JS)}
PAGES["/en/race"] = ("voice/index_en.html", HTML)              # the earlier look, only on my own computer: not found without that file

class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body=b"", kind="text/plain; charset=utf-8"):
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def clip(self):
        "Path of the clip in the URL, or None. Other websites must not be able to use this server."
        host, origin = self.headers.get("Host"), self.headers.get("Origin")
        match = CLIP.fullmatch(self.path)
        if host not in (f"127.0.0.1:{PORT}", f"localhost:{PORT}") or origin not in (None, f"http://{host}") or not match:
            self.reply(403, b"not allowed")
            return None
        return DATA / match[1] / match[2]

    def do_GET(self):
        if self.path in PAGES:
            name, kind = PAGES[self.path]
            file = HERE.parent / name
            return self.reply(200, file.read_bytes(), kind) if file.exists() else self.reply(404, b"not found")
        if self.path == "/clips":
            newest = lambda w: sorted((DATA / w).glob("*.wav"), key=lambda f: f.stat().st_mtime, reverse=True)
            return self.reply(200, json.dumps({"clips": {w: [f.name for f in newest(w)] for w in WORDS}, "folder": str(DATA)}).encode(), "application/json")
        if self.path.startswith("/clip/"):
            if not (path := self.clip()):
                return
            return self.reply(200, path.read_bytes(), "audio/wav") if path.exists() else self.reply(404, b"not found")
        if self.path == "/en/clips":                           # only speakers the circuit never trained on
            return self.reply(200, json.dumps({"clips": {w: [f.name for f in sorted((ENGLISH_DATA / w).glob("*_test.wav"))] for w in ENGLISH}}).encode(), "application/json")
        if match := ENGLISH_CLIP.fullmatch(self.path):
            path = ENGLISH_DATA / match[1] / match[2]
            return self.reply(200, path.read_bytes(), "audio/wav") if path.exists() else self.reply(404, b"not found")
        self.reply(404, b"not found")

    def do_POST(self):
        if not (path := self.clip()):
            return
        size = int(self.headers.get("Content-Length") or 0)
        if not 0 < size < 40000:
            return self.reply(400, b"wrong size")
        body = self.rfile.read(size)
        try:
            with wave.open(io.BytesIO(body)) as w:
                good = (w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()) == (1, 2, 16000, 16000)
        except (wave.Error, EOFError):
            good = False
        if not good:
            return self.reply(400, b"not a 1-second 16 kHz mono clip")
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            with open(path, "xb") as f:                        # never overwrite a recording
                f.write(body)
        except FileExistsError:
            return self.reply(409, b"that clip already exists")
        self.reply(200, b"saved")

    def do_DELETE(self):
        if not (path := self.clip()):
            return
        if not path.exists():
            return self.reply(404, b"not found")
        bin_ = DATA / "deleted"                                # moved, not erased, so a wrong click can be undone
        bin_.mkdir(exist_ok=True)
        path.rename(bin_ / f"{path.parent.name}_{path.name}")
        self.reply(200, b"deleted")

    def log_message(self, *args):
        pass

if __name__ == "__main__":
    print(f"Recorder: http://127.0.0.1:{PORT}\nRace: http://127.0.0.1:{PORT}/race\nDigits: http://127.0.0.1:{PORT}/digits\nClips go to: {DATA}\nPress Ctrl+C to stop.", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()

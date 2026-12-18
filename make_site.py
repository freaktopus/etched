"""Copies the race and the digit page into a folder that any web server can show, without server.py.

python3 make_site.py _site      GitHub runs this after every push and shows the result at https://freaktopus.github.io/etched/

Your own voice clips (voice_data/) are never copied. The English ones (voice/clips_en/) are from the Multilingual Spoken Words Corpus, which allows it."""
import json, re, shutil, sys
from pathlib import Path

HERE, OUT = Path(__file__).resolve().parent, Path(sys.argv[1]).expanduser()
COPY = {"voice/index.html": "race.html", "viewer/index.html": "digits.html", "recorder/listen.js": "listen.js", "voice/voice_data_en.js": "en/voice_data.js",
        **{f"voice/{n}.js": f"{n}.js" for n in ("circuit", "race", "track", "sound", "voice_data")},
        **{f"viewer/{n}": n for n in ("shared.css", "shared.js", "schematic.js", "network3d.js", "circuit_data.js")}}

(OUT / "en").mkdir(parents=True, exist_ok=True)
for source, target in COPY.items():
    shutil.copyfile(HERE / source, OUT / target)
for page in ("race.html", "digits.html"):                        # every file a page asks for must be there
    missing = [f for f in re.findall(r'(?:src|href)="([\w./]+\.(?:js|css))"', (OUT / page).read_text()) if not (OUT / f).exists()]
    assert not missing, f"{page} needs {missing}"

clips = HERE / "voice/clips_en"                                  # a few words by speakers the circuit never trained on
shutil.copytree(clips, OUT / "en/clip", dirs_exist_ok=True)
(OUT / "en/clips").write_text(json.dumps({"clips": {f.name: sorted(c.name for c in f.glob("*.wav")) for f in sorted(clips.iterdir()) if f.is_dir()}}))
(OUT / "clips").write_text(json.dumps({"clips": {w: [] for w in ("baya", "daya", "chito", "susto", "nothing")}}))
(OUT / "index.html").write_text('<!DOCTYPE html>\n<html lang="en"><meta charset="utf-8"><title>Etched</title><meta http-equiv="refresh" content="0; url=race"><a href="race">Voice race</a>, <a href="digits">digits</a></html>\n')
print(sum(f.stat().st_size for f in OUT.rglob("*") if f.is_file()) // 1024, "KB in", OUT)

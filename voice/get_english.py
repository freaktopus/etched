"""Picks the English clips out of the Multilingual Spoken Words Corpus (MLCommons, CC-BY 4.0) and saves them in voice_data_en/.

python3 get_english.py FOLDER     FOLDER holds these files from huggingface.co/datasets/MLCommons/ml_spoken_words, in any subfolder:
                                  data/opus/en/train/audio/40, 59, 64 and 65.tar.gz, and data/splits/en/splits.tar.gz. Needs ffmpeg.
The archives are sorted by alphabet, so these four hold left, right, slow and speed. Other words in them become "nothing".
A clip is named mswc_<speaker>_<recording>_<part>.wav. The part goes by speaker, so nobody is in both training and test.
"""
import csv
import io
import subprocess
import sys
import tarfile
import wave
import zlib
from collections import Counter
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "voice_data_en"
COMMANDS = ["left", "right", "speed", "slow"]
PER_COMMAND, PER_SPEAKER, PER_OTHER = 1500, 6, 3              # at most this many clips of a command, of one person saying it, and of any other word
ALIKE = ["ride", "rice", "rise", "ripe", "rock", "road", "roll", "run", "led", "let", "leg", "less", "lent", "lest", "last", "late", "left-hand", "speak", "speech",
         "spend", "spin", "spot", "space", "sleep", "slope", "slip", "sly", "snow", "so", "sew", "solo", "small", "smile", "said", "robe", "role", "row"]
SAME = ("left", "right", "speed", "slow", "rite", "sloe")     # "rights", "slowly" and "speeding" are too close to call them nothing


def part(speaker):
    return ["test", "dev", "train", "train", "train", "train", "train"][zlib.crc32(speaker.encode()) % 7]


def pick(path, speakers):
    "Read one archive from start to end and keep the clips we want: [(word, name, opus bytes)]."
    count, said, kept = Counter(), Counter(), []
    with tarfile.open(path, "r|gz") as archive:
        for item in archive:
            word, _, number = Path(item.name).name.removesuffix(".opus").partition("_common_voice_en_")
            if not number.isdigit() or not (speaker := speakers.get((word, number))):
                continue
            command = word in COMMANDS
            if not command and (word.startswith(SAME) or not word.isascii() or not word.isalpha()):
                continue
            limit = PER_COMMAND if command else 60 if word in ALIKE else PER_OTHER
            if count[word] >= limit or said[word, speaker] >= PER_SPEAKER:
                continue
            count[word] += 1; said[word, speaker] += 1
            kept.append((word, f"mswc_{zlib.crc32(speaker.encode()):08x}_{number}_{part(speaker)}.wav", archive.extractfile(item).read()))
    return kept


def save(clip):
    "Opus to one second of 16 kHz sound, the format of our own recordings."
    word, name, data = clip
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", "pipe:0", "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1"], input=data, capture_output=True).stdout
    if len(raw) < 24000:
        return False
    folder = OUT / (word if word in COMMANDS else "nothing")
    name = name if word in COMMANDS else name.replace("_", f"-{word[:30]}_", 1)      # mswc-river_..., because one recording can give several words
    with wave.open(str(folder / name), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)
        w.writeframes(raw[:32000].ljust(32000, b"\0"))
    return True


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    speakers = {}
    with tarfile.open(next(folder.rglob("splits.tar.gz")), "r:gz") as archive:
        for item in archive:
            if item.isfile() and item.name.endswith(".csv") and "train" in Path(item.name).name:
                for row in csv.DictReader(io.TextIOWrapper(archive.extractfile(item), "utf-8")):
                    if row["WORD"][:1] in "lrs" and row["VALID"].lower() == "true":
                        speakers[row["WORD"], Path(row["LINK"]).stem.rpartition("_")[2]] = row["SPEAKER"]
    print(len(speakers), "clips listed")
    for word in COMMANDS + ["nothing"]:
        (OUT / word).mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(4) as pool:
        clips = [c for found in pool.map(pick, [next(folder.rglob(f"{n}.tar.gz")) for n in (40, 59, 64, 65)], [speakers] * 4) for c in found]
    with ThreadPoolExecutor(8) as pool:
        print(sum(pool.map(save, clips)), "clips saved of", len(clips))
    for word in COMMANDS + ["nothing"]:
        names = [f.stem.split("_") for f in (OUT / word).glob("*.wav")]
        print(word, dict(Counter(n[3] for n in names)), len({n[1] for n in names}), "speakers")

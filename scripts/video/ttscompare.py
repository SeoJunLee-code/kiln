#!/usr/bin/env python3
"""Compare TTS engines by what a speech recogniser hears back (a measured stand-in, not a
listening test): each engine speaks the same sentences, Whisper transcribes them, and the
character error rate (CER) against the script is reported with the synthesis speed.

    python3 scripts/video/ttscompare.py WHISPER_DIR [OUT.json] [--ko ZIPFORMER_KO_DIR]
    python3 scripts/video/ttscompare.py WHISPER_DIR --check out/video/ep01
        the lines of a made episode, each against its script (flags CER > 0.10)

WHISPER_DIR: an unpacked sherpa-onnx Whisper model (or, for Korean, the transducer
    sherpa-onnx-zipformer-korean-2024-06-24 from the same asr-models release), e.g. sherpa-onnx-whisper-small from
https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models (multilingual).
CER says whether the words come through. It says nothing about how natural the voice
sounds: that still needs a person (or a MOS model) to listen.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import wave

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import tts  # noqa: E402

SENTENCES = {
    "ko": [
        "같은 AI가 같은 명세로 게임을 만들었습니다.",
        "생명 게임 편집기에서 킬른은 고도보다 네 배 빨랐습니다.",
        "3D 자동차 경주에서는 세 번 모두 실패했습니다.",
        "판정에 걸린 시간이 문제였습니다.",
        "다음 주에는 시작 장면을 고르는 규칙을 고칩니다.",
        "이 영상의 숫자는 모두 저장소에 있는 기록에서 왔습니다.",
    ],
    "en": [
        "The same AI built the same game from the same spec.",
        "On the Game of Life editor, Kiln was four times faster than Godot.",
        "On the 3D car race, it failed all three times.",
        "The judge took too long to check the game.",
        "Next week we fix how the engine picks the first scene.",
        "Every number in this video comes from a record in the repository.",
    ],
}
RUNS = [
    ("kokoro", "am_michael", "en"),
    ("kokoro", "af_heart", "en"),
    ("piper", None, "en"),
    ("espeak", "en-us", "en"),
    ("supertonic3", "M1", "en"),
    ("supertonic3", "M1", "ko"),
    ("supertonic3", "F1", "ko"),
    ("supertonic2", "M1", "ko"),
    ("mimic3", None, "ko"),
    ("espeak", "ko", "ko"),
]


ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()
ORD = {"one": "first", "two": "second", "three": "third", "five": "fifth", "eight": "eighth", "nine": "ninth", "twelve": "twelfth"}


def words(n):
    """An integer below a million in English words, so 31 and 'thirty-one' compare equal."""
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + ("" if n % 10 == 0 else " " + ONES[n % 10])
    if n < 1000:
        return ONES[n // 100] + " hundred" + ("" if n % 100 == 0 else " " + words(n % 100))
    return words(n // 1000) + " thousand" + ("" if n % 1000 == 0 else " " + words(n % 1000))


def spell_numbers(s):
    def ordinal(m):
        w = words(int(m.group(1))).split(" ")
        last = w[-1]
        w[-1] = ORD.get(last, last[:-1] + "ieth" if last.endswith("y") else last + "th")
        return " ".join(w)
    s = re.sub(r"(\d+)(?:st|nd|rd|th)\b", ordinal, s)
    s = re.sub(r"(\d+)\.(\d+)", lambda m: words(int(m.group(1))) + " point " + " ".join(ONES[int(d)] for d in m.group(2)), s)
    return re.sub(r"\d+", lambda m: words(int(m.group(0))), s)


def norm(s, lang):
    s = s.lower()
    if lang == "ko":
        s = s.replace("3d", "쓰리디").replace("ai", "에이아이")
        return re.sub(r"[^가-힣a-z0-9]", "", s)
    s = spell_numbers(s.replace("3d", "three d"))
    return re.sub(r"[^a-z]", "", s)


def edits(a, b):
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def recogniser(d):
    """Whisper (any language) or a transducer such as sherpa-onnx-zipformer-korean-2024-06-24.

    Whisper small drops Korean syllables even on people speaking (2026-12-17: CER 0.09-0.27 on the
    zipformer-korean model's own four recordings, where the zipformer reads 0.00-0.06), so Korean
    narration is checked with the Korean zipformer.
    """
    import sherpa_onnx

    if any("joiner" in f for f in os.listdir(d)):
        part = lambda p: next(os.path.join(d, f) for f in sorted(os.listdir(d)) if f.startswith(p) and f.endswith(".onnx") and ".int8." not in f)
        asr = sherpa_onnx.OfflineRecognizer.from_transducer(
            encoder=part("encoder"), decoder=part("decoder"), joiner=part("joiner"),
            tokens=os.path.join(d, "tokens.txt"), num_threads=os.cpu_count() or 2)
        return lambda lang: asr

    pick = lambda part: next(os.path.join(d, f) for f in sorted(os.listdir(d)) if f.endswith(f"{part}.int8.onnx"))
    tokens = next(os.path.join(d, f) for f in os.listdir(d) if f.endswith("tokens.txt"))
    return lambda lang: sherpa_onnx.OfflineRecognizer.from_whisper(
        encoder=pick("encoder"), decoder=pick("decoder"), tokens=tokens, language=lang, task="transcribe",
        num_threads=os.cpu_count() or 2)


def read16k(path):
    out = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(out, dtype=np.float32)


def heard(asr, wav):
    s = asr.create_stream()
    s.accept_waveform(16000, read16k(wav))
    asr.decode_stream(s)
    return s.result.text.strip()


def check(asr_for, out):
    job = json.load(open(os.path.join(out, "tts", "job.json"), encoding="utf-8"))
    lang = job.get("lang") or ("ko" if tts.hangul(job["lines"][0]["text"]) else "en")
    asr = asr_for(lang)
    errs = chars = bad = 0
    for line in job["lines"]:
        text = heard(asr, os.path.join(out, "tts", line["id"] + ".wav"))
        a, b = norm(line["text"], lang), norm(text, lang)
        e = edits(a, b)
        errs += e
        chars += len(a)
        if e / max(1, len(a)) > 0.10:
            bad += 1
            print(f"CHECK {line['id']} cer={e / max(1, len(a)):.2f}\n  said:  {line['text']}\n  heard: {text}")
    print(f"{out}: {len(job['lines'])} lines, CER {errs / max(1, chars):.3f}, {bad} over 0.10")
    return bad


def main():
    args = sys.argv[1:]
    ko_dir = None
    if "--ko" in args:
        i = args.index("--ko")
        ko_dir = args[i + 1]
        del args[i:i + 2]
    base = recogniser(args[0])
    ko = recogniser(ko_dir) if ko_dir else None
    asr_for = lambda lang: ko(lang) if ko and lang == "ko" else base(lang)
    if len(args) > 2 and args[1] == "--check":
        sys.exit(1 if check(asr_for, args[2]) else 0)
    out_file = args[1] if len(args) > 1 else None
    results = []
    tmp = tempfile.mkdtemp(prefix="ttscompare-")
    for engine, voice, lang in RUNS:
        lines = [{"id": f"{lang}{i}", "text": t} for i, t in enumerate(SENTENCES[lang])]
        job = os.path.join(tmp, "job.json")
        json.dump({"engine": engine, "voice": voice, "lang": lang, "lines": lines}, open(job, "w"))
        if engine in tts.SUPERTONIC and not os.path.isdir(os.path.join(tts.ROOT, tts.SUPERTONIC[engine])):
            print(f"{engine:7} skipped: no model (python3 scripts/video/tts.py fetch {engine})")
            continue
        d = os.path.join(tmp, f"{engine}-{voice}")
        t0 = time.time()
        tts.say(job, d)
        took = time.time() - t0
        durs = json.load(open(os.path.join(d, "durations.json")))
        asr = asr_for(lang)
        errs = chars = 0
        heard = []
        for line in lines:
            s = asr.create_stream()
            s.accept_waveform(16000, read16k(os.path.join(d, line["id"] + ".wav")))
            asr.decode_stream(s)
            text = s.result.text.strip()
            heard.append(text)
            a, b = norm(line["text"], lang), norm(text, lang)
            errs += edits(a, b)
            chars += len(a)
        audio = sum(durs.values())
        r = {"engine": engine, "voice": voice, "lang": lang, "cer": round(errs / chars, 3),
             "audio_s": round(audio, 1), "synth_s": round(took, 1), "rtf": round(took / audio, 3), "heard": heard}
        results.append(r)
        print(f"{engine:7} {str(voice):10} {lang}  CER {r['cer']:.3f}  audio {r['audio_s']:5.1f}s  synth {r['synth_s']:5.1f}s  RTF {r['rtf']:.3f}", flush=True)
    if out_file:
        json.dump({"asr": os.path.basename(os.path.normpath(args[0])), "asr_ko": ko_dir and os.path.basename(os.path.normpath(ko_dir)), "cpus": os.cpu_count(), "results": results},
                  open(out_file, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()

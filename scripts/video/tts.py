#!/usr/bin/env python3
"""Text to speech for Kiln devlog videos, offline, with open models (sherpa-onnx, Supertonic).

    python3 scripts/video/tts.py fetch [ENGINE...]      download models (github.com releases, huggingface.co)
    python3 scripts/video/tts.py say JOB.json OUTDIR    one WAV per line, and OUTDIR/durations.json
    python3 scripts/video/tts.py voices                 engines and their voices

JOB.json: {"engine": "kokoro", "voice": "am_michael", "speed": 1.0, "lang": "en",
           "lines": [{"id": "s01-0", "text": "..."}]}

Engines (all run on the CPU, no network after fetch):
  kokoro   Kokoro-82M v1.0 (Apache-2.0). English (US/GB voices). No Korean.
  piper    Piper en_US ryan-high (MIT code, voice CC-BY/public data). English.
  mimic3   Mimic3 ko_KO kss_low (MPL code, KSS data CC-BY-NC-SA 4.0: not for monetised videos). Korean.
  espeak   espeak-ng (GPL-3, no model download). Korean and English, robotic.
  supertonic2, supertonic3   Supertone's Supertonic (code MIT, model OpenRAIL-M), ONNX, voices
           M1..M5 and F1..F5. Korean and English (3: 31 languages). pip install supertonic==1.3.1;
           the model comes from huggingface.co, whose large files are served from us.aws.cdn.hf.co.

Models go to $KILN_TTS_MODELS (default ~/.cache/kiln-tts).
"""
import json
import os
import subprocess
import sys
import tarfile
import urllib.request
import wave

ROOT = os.environ.get("KILN_TTS_MODELS", os.path.expanduser("~/.cache/kiln-tts"))
RELEASE = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/"
MODELS = {
    "kokoro": "kokoro-multi-lang-v1_0",
    "piper": "vits-piper-en_US-ryan-high",
    "mimic3": "vits-mimic3-ko_KO-kss_low",
}
LANG = {"kokoro": "en", "piper": "en", "mimic3": "ko", "espeak": "ko|en", "supertonic2": "ko|en", "supertonic3": "ko|en"}
SUPERTONIC = {"supertonic2": "supertonic-2", "supertonic3": "supertonic-3"}


def hangul(text):
    return any("\uac00" <= c <= "\ud7a3" for c in text)


def fetch(engines):
    os.makedirs(ROOT, exist_ok=True)
    for e in engines or MODELS:
        if e in SUPERTONIC:
            # huggingface_hub fetches through the Xet store (cas-server.xethub.hf.co) when hf_xet is
            # installed; that host is not open here, the plain LFS path (us.aws.cdn.hf.co) is.
            os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
            from supertonic.loader import download_model, has_all_onnx_modules

            d = os.path.join(ROOT, SUPERTONIC[e])
            if not has_all_onnx_modules(d):
                print(f"get huggingface.co Supertone/{SUPERTONIC[e]}")
                download_model(d, SUPERTONIC[e])
            print(f"ok {e} {d}")
            continue
        name = MODELS[e]
        if os.path.isdir(os.path.join(ROOT, name)):
            print(f"ok {e} {name} (have it)")
            continue
        tmp = os.path.join(ROOT, name + ".tar.bz2")
        print(f"get {RELEASE}{name}.tar.bz2")
        urllib.request.urlretrieve(RELEASE + name + ".tar.bz2", tmp)
        with tarfile.open(tmp) as t:
            t.extractall(ROOT, filter="data")
        os.remove(tmp)
        print(f"ok {e} {name}")


class Supertonic:
    """The Supertonic pipeline behind the same generate() as sherpa-onnx's OfflineTts."""

    def __init__(self, e):
        from supertonic import TTS

        d = os.path.join(ROOT, SUPERTONIC[e])
        if not os.path.isdir(d):
            sys.exit(f"no model for {e}: run `python3 scripts/video/tts.py fetch {e}`")
        self.tts = TTS(model=SUPERTONIC[e], model_dir=d, auto_download=False)

    def generate(self, text, voice=None, speed=1.0, lang=None):
        import types

        style = self.tts.get_voice_style(voice or "M1")
        wav, _ = self.tts.synthesize(text, voice_style=style, speed=speed, lang=lang or ("ko" if hangul(text) else "en"))
        return types.SimpleNamespace(samples=trim(wav[0], self.tts.sample_rate), sample_rate=self.tts.sample_rate)


def trim(samples, rate, keep=0.06, floor=1e-3):
    """Cut the silence Supertonic leaves at both ends (about 0.4-0.7 s, measured 2026-12-17: the
    subtitles showed half a second before the voice), keeping `keep` seconds so no sound is cut."""
    import numpy as np

    a = np.asarray(samples, dtype=np.float32)
    loud = np.nonzero(np.abs(a) > floor)[0]
    if len(loud) == 0:
        return a
    pad = int(keep * rate)
    return a[max(0, loud[0] - pad):min(len(a), loud[-1] + 1 + pad)]


def engine(e):
    if e in SUPERTONIC:
        return Supertonic(e)
    import sherpa_onnx  # pip install sherpa-onnx==1.12.40 (2.x left out the espeak-ng frontend these models need)

    d = os.path.join(ROOT, MODELS[e])
    if not os.path.isdir(d):
        sys.exit(f"no model for {e}: run `python3 scripts/video/tts.py fetch {e}`")
    if e == "kokoro":
        model = sherpa_onnx.OfflineTtsModelConfig(
            kokoro=sherpa_onnx.OfflineTtsKokoroModelConfig(
                model=f"{d}/model.onnx", voices=f"{d}/voices.bin", tokens=f"{d}/tokens.txt",
                data_dir=f"{d}/espeak-ng-data", lang="en-us"),
            num_threads=int(os.environ.get("KILN_TTS_THREADS", os.cpu_count() or 2)))
    else:
        onnx = [f for f in os.listdir(d) if f.endswith(".onnx")][0]
        model = sherpa_onnx.OfflineTtsModelConfig(
            vits=sherpa_onnx.OfflineTtsVitsModelConfig(
                model=f"{d}/{onnx}", tokens=f"{d}/tokens.txt", data_dir=f"{d}/espeak-ng-data"),
            num_threads=int(os.environ.get("KILN_TTS_THREADS", os.cpu_count() or 2)))
    return sherpa_onnx.OfflineTts(sherpa_onnx.OfflineTtsConfig(model=model, max_num_sentences=1))


def speaker(e, voice):
    if e != "kokoro" or voice is None:
        return 0
    names = "af_alloy,af_aoede,af_bella,af_heart,af_jessica,af_kore,af_nicole,af_nova,af_river,af_sarah,af_sky,am_adam,am_echo,am_eric,am_fenrir,am_liam,am_michael,am_onyx,am_puck,am_santa,bf_alice,bf_emma,bf_isabella,bf_lily,bm_daniel,bm_fable,bm_george,bm_lewis".split(",")
    return names.index(voice) if voice in names else int(voice)


def write_wav(path, samples, rate):
    import numpy as np

    pcm = (np.clip(np.asarray(samples, dtype=np.float32), -1, 1) * 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())


def say(job_file, out):
    job = json.load(open(job_file, encoding="utf-8"))
    e, voice, speed = job.get("engine", "kokoro"), job.get("voice"), float(job.get("speed", 1.0))
    os.makedirs(out, exist_ok=True)
    durations = {}
    tts = None if e == "espeak" else engine(e)
    for line in job["lines"]:
        path = os.path.join(out, line["id"] + ".wav")
        if e == "espeak":
            v = voice or ("ko" if any("가" <= c <= "힣" for c in line["text"]) else "en-us")
            subprocess.run(["espeak-ng", "-v", v, "-s", str(int(165 * speed)), "-w", path, line["text"]], check=True)
            with wave.open(path) as w:
                durations[line["id"]] = w.getnframes() / w.getframerate()
            continue
        if e in SUPERTONIC:
            audio = tts.generate(line["text"], voice=voice, speed=speed, lang=job.get("lang"))
        else:
            audio = tts.generate(line["text"], sid=speaker(e, voice), speed=speed)
        write_wav(path, audio.samples, audio.sample_rate)
        durations[line["id"]] = len(audio.samples) / audio.sample_rate
        print(f"ok {line['id']} {durations[line['id']]:.2f}s", flush=True)
    json.dump(durations, open(os.path.join(out, "durations.json"), "w"), indent=1)


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "fetch":
        fetch(sys.argv[2:])
    elif cmd == "say" and len(sys.argv) == 4:
        say(sys.argv[2], sys.argv[3])
    elif cmd == "voices":
        for e, lang in LANG.items():
            print(f"{e:12} {lang:6} {MODELS.get(e) or SUPERTONIC.get(e) or '(system espeak-ng)'}")
    else:
        sys.exit(__doc__)

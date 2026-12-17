# scripts/video: devlog videos made by script

An episode is a JSON file (`episodes/*.json`): scenes, each with a visual and the sentences
spoken over it in English and Korean. `make.ts` turns it into an MP4, subtitle files and a
YouTube description with chapters. Nothing is filmed or drawn by hand: the narration is open
TTS, the charts are drawn from the numbers in the file, and engine footage is the real player
stepped tick by tick (the same path as `kiln look`).

```
pip install sherpa-onnx==1.12.40          # 2.x left out the espeak-ng frontend the models need
python3 scripts/video/tts.py fetch        # models from github.com/k2-fsa/sherpa-onnx releases (~530 MB); Supertonic from huggingface.co
node scripts/video/make.ts scripts/video/episodes/ep01.json            # -> out/video/ep01/ (English edition)
node scripts/video/make.ts scripts/video/episodes/ep01-ko.json         # -> out/video/ep01-ko/ (Korean edition)
node scripts/video/make.ts scripts/video/episodes/ep01.json --still 12 # one frame, to check a layout
node scripts/video/make.ts scripts/video/episodes/short01.json --burn ko  # Korean captions drawn in
node scripts/video/make.ts scripts/video/episodes/short01.json --size square  # X clip, 1080x1080
node scripts/video/make.ts scripts/video/episodes/week01-card.json  # X picture: week01-card.png
node scripts/video/make.ts scripts/video/episodes/ep01.json --lang ko  # spoken in Korean (voices.ko)
python3 scripts/video/ttscompare.py WHISPER_DIR   # TTS engines measured by what Whisper hears back
python3 scripts/video/ttscompare.py WHISPER_DIR --check out/video/ep01   # English narration
python3 scripts/video/ttscompare.py ZIPFORMER_KO_DIR --check out/video/ep01-ko   # Korean: Whisper small drops Korean syllables
```

Needs ffmpeg and Chrome (`KILN_CHROME`, as for `kiln look`). Output goes to `out/video/<id>/`
(git ignores `out/`): `<id>.mp4`, `<id>.en.srt`, `<id>.ko.srt`, `description.en.txt`,
`description.ko.txt`, `timeline.json`.

| File | What it does |
|---|---|
| `make.ts` | TTS → timeline → narration track → engine footage → frames → ffmpeg (H.264, AAC, −14 LUFS) |
| `timeline.ts` | When each scene and sentence starts, SRT, chapters (tested by `tests/video.test.ts`) |
| `stage.js`, `stage.html` | Draws one frame for a time t on a canvas; the same t gives the same picture |
| `tts.py` | Kokoro / Piper (English), Mimic3 KSS (Korean, non-commercial data), espeak-ng via sherpa-onnx; Supertonic 2 and 3 (Korean and English) via `pip install supertonic==1.3.1` |
| `ttscompare.py` | Speaks fixed sentences with each engine and reports Whisper's character error rate |

Visuals (`visual.kind`): `title`, `stat` (a counting number), `bars`, `grid` (pass rates),
`stack` (scoreboard rows), `terminal` and `code` (lines typed in), `clip` (engine footage),
`list`, `countdown`, `end`, `tiles` (numbers side by side: the weekly card). An episode's
`post` is written to `post.<lang>.txt` with its length as X counts it (link 23, Hangul 2). Put a number on screen only with the file it came from in the `note`.

The plan these serve (series, script template, rules, sponsorship) is
[`docs/PROMO-2026-12-16.ko.md`](../../docs/PROMO-2026-12-16.ko.md).

The two editions of an episode are two files with the same scenes, each written in its own language
(`ep01.json`, `ep01-ko.json`): not a translation track. The Korean ASR for `--check` is
`sherpa-onnx-zipformer-korean-2024-06-24` from the sherpa-onnx `asr-models` release.

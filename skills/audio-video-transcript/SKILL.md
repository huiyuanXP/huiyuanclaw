---
name: audio-video-transcript
description: Extract and summarize spoken content from local audio or video files using faster-whisper. Use when the user attaches or references mp3, m4a, wav, webm, mp4, mov, mkv, or other media and asks for transcription, subtitles, STT, content extraction, a summary, or what the media is mainly about. Prefer large Whisper models only when benchmark speed is at least 3x realtime.
---

# Audio/Video Transcript

Use this skill for local media STT and content extraction. It is adapted from the Hermes Whisper skill, but optimized for RemoteLab's local attachment workflow.

## Default Workflow

1. Confirm the media path exists and inspect it with `ffprobe`.
2. Run `scripts/transcribe_media.py` with the Hermes Python environment when available:

```bash
/home/ally/.hermes/hermes-agent/venv/bin/python skills/audio-video-transcript/scripts/transcribe_media.py MEDIA_PATH --language zh --model small
```

3. Read the generated transcript before answering.
4. Summarize the content in the user's language and link transcript artifacts with RemoteLab preview links.

## Model Policy

- User preference: use `large-v3` for quality when it is fast enough.
- Gate for `large-v3`: benchmark speed must be `>= 3.0x` realtime, meaning transcription time is no more than one third of media duration.
- If `large-v3` is missing, cannot load, or benchmarks below `3.0x`, use `small` by default for Chinese and general daily recordings.
- Use `tiny` only for quick smoke tests or when speed matters more than accuracy.
- Current known RemoteLab machine profile: CPU-only faster-whisper is available via Hermes venv. `large-v3` is cached locally, but full-file benchmark on 2026-07-09 reached only `1.77x` realtime, below the `3.0x` gate. Keep `small` as the default unless a new benchmark on representative media proves `large-v3` is fast enough.

Benchmark a model on the first 60 seconds:

```bash
/home/ally/.hermes/hermes-agent/venv/bin/python skills/audio-video-transcript/scripts/transcribe_media.py MEDIA_PATH --model large-v3 --language zh --benchmark-only --sample-seconds 60 --min-speed 3
```

If the command fails or speed is below `3x`, do not use `large-v3` for the full file.

If the 60-second sample barely passes, benchmark the full representative file with a fast decoding setting before changing the default:

```bash
/home/ally/.hermes/hermes-agent/venv/bin/python skills/audio-video-transcript/scripts/transcribe_media.py MEDIA_PATH --model large-v3 --language zh --benchmark-only --beam-size 1 --min-speed 3
```

For the latest benchmark snapshot on this machine, read [references/benchmark-2026-07-09.md](references/benchmark-2026-07-09.md).

## Outputs

The script writes:

- `*.transcript.txt` timestamped transcript
- `*.transcript.json` structured segments and benchmark metadata
- `*.transcript.srt` subtitle file

## Notes

- Specify `--language zh` for Chinese when likely; language hints improve speed and quality.
- Whisper can misrecognize names, game terms, technical terms, and casual filler words. Mention uncertainty when summarizing.
- Do not upload private media to external STT APIs unless the user explicitly asks for cloud transcription.

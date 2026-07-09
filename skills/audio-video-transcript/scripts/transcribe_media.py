#!/usr/bin/env python3
import argparse
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path


def run(cmd):
    return subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)


def ffprobe_duration(path):
    result = run([
        "ffprobe",
        "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        str(path),
    ])
    return float(result.stdout.strip())


def make_sample(path, seconds):
    temp = tempfile.NamedTemporaryFile(prefix="remotelab-stt-", suffix=".wav", delete=False)
    temp.close()
    run([
        "ffmpeg",
        "-y",
        "-i", str(path),
        "-t", str(seconds),
        "-vn",
        "-ac", "1",
        "-ar", "16000",
        "-f", "wav",
        temp.name,
    ])
    return Path(temp.name)


def srt_timestamp(seconds):
    millis = int(round(seconds * 1000))
    h, rem = divmod(millis, 3600_000)
    m, rem = divmod(rem, 60_000)
    s, ms = divmod(rem, 1000)
    return f"{h:02}:{m:02}:{s:02},{ms:03}"


def write_outputs(source, output_dir, result):
    stem = source.name
    output_dir.mkdir(parents=True, exist_ok=True)
    txt_path = output_dir / f"{stem}.transcript.txt"
    json_path = output_dir / f"{stem}.transcript.json"
    srt_path = output_dir / f"{stem}.transcript.srt"

    segments = result["segments"]
    txt_path.write_text(
        "\n".join(f"[{s['start']:.1f}-{s['end']:.1f}] {s['text']}" for s in segments) + "\n",
        encoding="utf-8",
    )

    json_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")

    srt_lines = []
    for idx, seg in enumerate(segments, 1):
        srt_lines.extend([
            str(idx),
            f"{srt_timestamp(seg['start'])} --> {srt_timestamp(seg['end'])}",
            seg["text"],
            "",
        ])
    srt_path.write_text("\n".join(srt_lines), encoding="utf-8")

    return txt_path, json_path, srt_path


def transcribe(path, args, source_duration):
    from faster_whisper import WhisperModel

    start_load = time.perf_counter()
    model = WhisperModel(args.model, device=args.device, compute_type=args.compute_type)
    load_seconds = time.perf_counter() - start_load

    start_transcribe = time.perf_counter()
    segments_iter, info = model.transcribe(
        str(path),
        language=args.language,
        task=args.task,
        beam_size=args.beam_size,
        vad_filter=not args.no_vad,
        initial_prompt=args.initial_prompt,
    )
    segments = []
    for seg in segments_iter:
        text = seg.text.strip()
        if text:
            segments.append({"start": seg.start, "end": seg.end, "text": text})
    transcribe_seconds = time.perf_counter() - start_transcribe

    speed = source_duration / transcribe_seconds if transcribe_seconds > 0 else 0
    return {
        "source": str(args.media),
        "model": args.model,
        "device": args.device,
        "compute_type": args.compute_type,
        "language": info.language,
        "language_probability": info.language_probability,
        "duration": source_duration,
        "load_seconds": load_seconds,
        "transcribe_seconds": transcribe_seconds,
        "speed": speed,
        "segments": segments,
    }


def main():
    parser = argparse.ArgumentParser(description="Transcribe audio/video with faster-whisper.")
    parser.add_argument("media", type=Path)
    parser.add_argument("--model", default="small")
    parser.add_argument("--language", default=None)
    parser.add_argument("--task", choices=["transcribe", "translate"], default="transcribe")
    parser.add_argument("--device", default="cpu")
    parser.add_argument("--compute-type", default="int8")
    parser.add_argument("--beam-size", type=int, default=5)
    parser.add_argument("--initial-prompt", default=None)
    parser.add_argument("--no-vad", action="store_true")
    parser.add_argument("--output-dir", type=Path, default=None)
    parser.add_argument("--benchmark-only", action="store_true")
    parser.add_argument("--sample-seconds", type=float, default=0)
    parser.add_argument("--min-speed", type=float, default=0)
    args = parser.parse_args()

    if not args.media.exists():
        raise SystemExit(f"Media file not found: {args.media}")

    if not shutil_which("ffprobe"):
        raise SystemExit("ffprobe is required")

    media_duration = ffprobe_duration(args.media)
    source_for_transcription = args.media
    measured_duration = media_duration
    temp_sample = None

    if args.sample_seconds and args.sample_seconds > 0 and args.sample_seconds < media_duration:
        if not shutil_which("ffmpeg"):
            raise SystemExit("ffmpeg is required for --sample-seconds")
        temp_sample = make_sample(args.media, args.sample_seconds)
        source_for_transcription = temp_sample
        measured_duration = min(args.sample_seconds, media_duration)

    try:
        result = transcribe(source_for_transcription, args, measured_duration)
    finally:
        if temp_sample:
            try:
                os.unlink(temp_sample)
            except OSError:
                pass

    if args.min_speed and result["speed"] < args.min_speed:
        print(json.dumps(result, ensure_ascii=False, indent=2))
        raise SystemExit(f"speed {result['speed']:.2f}x is below required {args.min_speed:.2f}x")

    if args.benchmark_only:
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return

    output_dir = args.output_dir or args.media.parent
    txt_path, json_path, srt_path = write_outputs(args.media, output_dir, result)
    result["outputs"] = {"txt": str(txt_path), "json": str(json_path), "srt": str(srt_path)}
    print(json.dumps(result, ensure_ascii=False, indent=2))


def shutil_which(name):
    from shutil import which
    return which(name)


if __name__ == "__main__":
    main()

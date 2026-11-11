#!/usr/bin/env python3
"""CPU transcription using locally installed sherpa-onnx model bundles."""

import argparse
import os
from pathlib import Path
import shutil
import sys
import tarfile
import tempfile
import textwrap
from urllib.request import urlopen

from transcribe_whisper import (
    configure_offline_env, extract_audio_chunk, probe_duration, write_vtt_cues,
)

PARAKEET = "parakeet-tdt-0.6b-v3"
QWEN = "qwen3-asr-0.6b"
BUNDLES = {
    PARAKEET: "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8",
    QWEN: "sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
}
FILES = {
    PARAKEET: ("encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt"),
    QWEN: ("conv_frontend.onnx", "encoder.int8.onnx", "decoder.int8.onnx",
           "tokenizer/vocab.json", "tokenizer/merges.txt", "tokenizer/tokenizer_config.json"),
}
PARAKEET_LANGS = frozenset("bg hr cs da nl en et fi fr de el hu it lv lt mt pl pt ro sk sl es sv ru uk".split())
SAMPLE_RATE = 16000
WINDOW_SECONDS = 60
MAX_SPEECH_SECONDS = 8


def model_directory(model):
    root = Path(os.getenv("MAM_MODEL_CACHE_DIR") or "/opt/mam-models")
    return root / "sherpa-onnx" / BUNDLES[model]


def has_model_files(model, directory):
    return all((directory / file).is_file() and (directory / file).stat().st_size > 0
               for file in FILES[model])


def prepare_models(models):
    from faster_whisper.utils import download_model

    _, whisper_cache = configure_offline_env()
    for model in models:
        if model == "large-v3-turbo":
            print(f"Preparing {model}", flush=True)
            download_model(model, cache_dir=whisper_cache, local_files_only=False)
            continue
        destination = model_directory(model)
        if has_model_files(model, destination):
            continue
        destination.parent.mkdir(parents=True, exist_ok=True)
        print(f"Preparing {model}", flush=True)
        with tempfile.TemporaryDirectory(dir=destination.parent) as temp:
            archive = Path(temp) / "model.tar.bz2"
            url = f"https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/{BUNDLES[model]}.tar.bz2"
            with urlopen(url, timeout=60) as response, archive.open("wb") as output:
                shutil.copyfileobj(response, output)
            extracted = Path(temp) / "files"
            extracted.mkdir()
            with tarfile.open(archive, "r:bz2") as bundle:
                for member in bundle:
                    relative = Path(member.name)
                    if relative.is_absolute() or ".." in relative.parts or not member.isfile():
                        continue
                    file = Path(*relative.parts[1:])
                    if file.as_posix() not in FILES[model]:
                        continue
                    target = extracted / file
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with bundle.extractfile(member) as source, target.open("wb") as output:
                        shutil.copyfileobj(source, output)
            if not has_model_files(model, extracted):
                raise RuntimeError(f"Incomplete model bundle: {model}")
            destination.mkdir(exist_ok=True)
            for file in FILES[model]:
                target = destination / file
                target.parent.mkdir(parents=True, exist_ok=True)
                (extracted / file).replace(target)


def create_recognizer(model):
    directory = model_directory(model)
    if not has_model_files(model, directory):
        raise RuntimeError(f"Offline model missing: {model}. Run python3 src/transcribe_onnx.py --prepare {model}")
    import sherpa_onnx

    threads = min(8, len(os.sched_getaffinity(0)) if hasattr(os, "sched_getaffinity") else (os.cpu_count() or 1))
    options = {
        "encoder": str(directory / "encoder.int8.onnx"),
        "decoder": str(directory / "decoder.int8.onnx"),
        "num_threads": threads,
        "provider": "cpu",
    }
    if model == PARAKEET:
        return sherpa_onnx.OfflineRecognizer.from_transducer(
            **options, joiner=str(directory / "joiner.int8.onnx"),
            tokens=str(directory / "tokens.txt"), model_type="nemo_transducer",
        )
    return sherpa_onnx.OfflineRecognizer.from_qwen3_asr(
        **options, conv_frontend=str(directory / "conv_frontend.onnx"),
        tokenizer=str(directory / "tokenizer"),
    )


def progress(percent, phase):
    print(f"MAM_PROGRESS={percent} {phase}", file=sys.stderr, flush=True)


def speech_cues(recognizer, waveform, offset, vad_options):
    from faster_whisper.vad import get_speech_timestamps

    for speech in get_speech_timestamps(waveform, vad_options):
        first, last = speech["start"], speech["end"]
        for start in range(first, last, MAX_SPEECH_SECONDS * SAMPLE_RATE):
            end = min(last, start + MAX_SPEECH_SECONDS * SAMPLE_RATE)
            stream = recognizer.create_stream()
            stream.accept_waveform(SAMPLE_RATE, waveform[start:end])
            recognizer.decode_stream(stream)
            lines = textwrap.wrap(" ".join(stream.result.text.split()), width=84)
            total_chars = sum(map(len, lines))
            cursor = start
            consumed = 0
            for line in lines:
                consumed += len(line)
                boundary = start + (end - start) * consumed / total_chars
                yield offset + cursor / SAMPLE_RATE, offset + boundary / SAMPLE_RATE, line
                cursor = boundary


def transcribe(args):
    from faster_whisper.audio import decode_audio
    from faster_whisper.vad import VadOptions

    lang = args.lang.lower().split("-")[0]
    if args.model == PARAKEET and lang not in PARAKEET_LANGS | {"", "auto", "und"}:
        raise ValueError("Parakeet does not support the selected language. For Turkish, select Whisper or Qwen3-ASR.")

    progress(10, "model_loading")
    recognizer = create_recognizer(args.model)
    progress(20, "transcribing")
    duration = probe_duration(args.input)
    vad_options = VadOptions(max_speech_duration_s=MAX_SPEECH_SECONDS)
    cues = []
    with tempfile.TemporaryDirectory(prefix="mam-onnx-asr-") as temp:
        if duration > WINDOW_SECONDS:
            wav = str(Path(temp) / "window.wav")
            for offset in range(0, int(duration) + 1, WINDOW_SECONDS):
                if offset >= duration:
                    break
                extract_audio_chunk(args.input, wav, offset, min(WINDOW_SECONDS, duration - offset))
                cues.extend(speech_cues(recognizer, decode_audio(wav), offset, vad_options))
                progress(min(88, 20 + int((offset + WINDOW_SECONDS) / duration * 68)), "transcribing")
        else:
            cues.extend(speech_cues(recognizer, decode_audio(args.input), 0, vad_options))
    progress(92, "writing_subtitles")
    Path(args.output).parent.mkdir(parents=True, exist_ok=True)
    write_vtt_cues(args.output, cues)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--prepare", nargs="*", choices=["large-v3-turbo", *BUNDLES])
    parser.add_argument("--model", choices=BUNDLES)
    parser.add_argument("--input")
    parser.add_argument("--output")
    parser.add_argument("--lang", default="")
    args = parser.parse_args()
    try:
        if args.prepare is not None:
            prepare_models(args.prepare or ["large-v3-turbo", *BUNDLES])
        else:
            if not (args.model and args.input and args.output):
                parser.error("--model, --input and --output are required for transcription")
            transcribe(args)
    except Exception as error:
        print(f"ONNX subtitle preparation or transcription failed: {error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

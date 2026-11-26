#!/usr/bin/env python3
import argparse
import os
import re
import sys

DEFAULT_MODEL_NAME = "Helsinki-NLP/opus-mt-tc-big-en-tr"
DEFAULT_MODEL_DIR_HINT = "/opt/mam-models/marian/opus-mt-tc-big-en-tr"
TIMESTAMP_RE = re.compile(r"\d{2}:\d{2}:\d{2}[.,]\d{3}|\d{2}:\d{2}[.,]\d{3}")
SENTENCE_END_RE = re.compile(r"[.!?…][\"'’”»\)\]]*$")
TRANSLATION_MAX_GROUP_SECONDS = 18.0
TRANSLATION_MAX_GROUP_CHARS = 420
TRANSLATION_MAX_GROUP_CUES = 10
TRANSLATION_MAX_CUE_GAP_SECONDS = 1.5


def emit_progress(value, phase=""):
    print(f"MAM_PROGRESS={value} {phase}".strip(), file=sys.stderr, flush=True)


def has_local_model(model_dir):
    if not model_dir or not os.path.isdir(model_dir):
        return False
    required = ["config.json"]
    return all(os.path.exists(os.path.join(model_dir, name)) for name in required)


def ensure_model(model_dir, model_name, allow_download=False):
    if has_local_model(model_dir):
        return
    if not allow_download:
        raise FileNotFoundError(
            f"Local subtitle translation model is missing at '{model_dir}'. "
            "Prepare it before runtime with scripts/prepare_offline_models.py "
            f"--marian-model --marian-model-dir {DEFAULT_MODEL_DIR_HINT}."
        )
    from transformers import MarianMTModel, MarianTokenizer

    os.makedirs(model_dir, exist_ok=True)
    print("Local translation model not found. Downloading once because --allow-download was set.", file=sys.stderr, flush=True)
    tokenizer = MarianTokenizer.from_pretrained(model_name)
    model = MarianMTModel.from_pretrained(model_name)
    tokenizer.save_pretrained(model_dir)
    model.save_pretrained(model_dir)


def split_blocks(content):
    text = content.replace("\r\n", "\n").replace("\r", "\n").lstrip("\ufeff")
    blocks = re.split(r"\n{2,}", text.strip())
    return blocks


def parse_subtitle_blocks(content, ext):
    blocks = split_blocks(content)
    header = []
    cues = []
    for block in blocks:
        lines = block.split("\n")
        stripped = [line.strip() for line in lines]
        if not stripped:
            continue
        first = stripped[0]
        if first.upper().startswith("WEBVTT") or first.upper().startswith(("NOTE", "STYLE", "REGION")):
            header.append(block)
            continue
        cue_index = ""
        time_idx = 0
        if ext == ".srt" and re.fullmatch(r"\d+", first or "") and len(stripped) > 1:
            cue_index = first
            time_idx = 1
        time_line = stripped[time_idx] if time_idx < len(stripped) else ""
        if "-->" not in time_line:
            header.append(block)
            continue
        text_lines = lines[time_idx + 1 :]
        cues.append({
            "index": cue_index,
            "time": time_line,
            "text": "\n".join(text_lines).strip(),
        })
    return header, cues


def render_subtitles(header, cues, ext):
    out = []
    if ext == ".vtt":
        if not any(str(item).upper().startswith("WEBVTT") for item in header):
            out.extend(["WEBVTT", ""])
        else:
            out.extend(header)
            out.append("")
    for idx, cue in enumerate(cues, start=1):
        if ext == ".srt":
            out.append(str(cue.get("index") or idx))
        out.append(str(cue.get("time") or ""))
        text = str(cue.get("text") or "").strip()
        if text:
            out.extend(text.split("\n"))
        out.append("")
    return "\n".join(out).rstrip() + "\n"


def _timestamp_seconds(value):
    parts = str(value or "").replace(",", ".").split(":")
    try:
        seconds = float(parts[-1])
        minutes = int(parts[-2]) if len(parts) >= 2 else 0
        hours = int(parts[-3]) if len(parts) >= 3 else 0
        return hours * 3600 + minutes * 60 + seconds
    except (TypeError, ValueError):
        return None


def _cue_time_range(cue):
    matches = TIMESTAMP_RE.findall(str(cue.get("time") or ""))
    if len(matches) < 2:
        return None, None
    return _timestamp_seconds(matches[0]), _timestamp_seconds(matches[1])


def _build_translation_groups(translatable, cues):
    groups = []
    current = []
    current_chars = 0

    def flush():
        nonlocal current, current_chars
        if current:
            groups.append(current)
        current = []
        current_chars = 0

    for item in translatable:
        cue_idx, text = item
        start_sec, end_sec = _cue_time_range(cues[cue_idx])
        if current:
            previous_idx = current[-1][0]
            _, previous_end = _cue_time_range(cues[previous_idx])
            gap = start_sec - previous_end if start_sec is not None and previous_end is not None else 0.0
            group_start, _ = _cue_time_range(cues[current[0][0]])
            group_duration = end_sec - group_start if end_sec is not None and group_start is not None else 0.0
            if (
                cue_idx != previous_idx + 1
                or gap > TRANSLATION_MAX_CUE_GAP_SECONDS
                or len(current) >= TRANSLATION_MAX_GROUP_CUES
                or current_chars + len(text) > TRANSLATION_MAX_GROUP_CHARS
                or (group_duration > 0 and group_duration > TRANSLATION_MAX_GROUP_SECONDS)
            ):
                flush()

        current.append(item)
        current_chars += len(text)
        if SENTENCE_END_RE.search(text.rstrip()):
            flush()

    flush()
    return groups


def _split_translation_across_cues(translated, source_texts):
    clean = re.sub(r"\s+", " ", str(translated or "")).strip()
    if not source_texts:
        return []
    tokens = clean.split()
    if len(source_texts) == 1:
        return [clean]
    if not tokens:
        return [""] * len(source_texts)

    source_weights = [max(1, len(re.findall(r"\w+", text, flags=re.UNICODE))) for text in source_texts]
    total_weight = sum(source_weights)
    chunks = []
    start = 0
    cumulative_weight = 0
    for cue_index, weight in enumerate(source_weights[:-1]):
        cumulative_weight += weight
        remaining_cues = len(source_weights) - cue_index - 1
        if len(tokens) - start <= remaining_cues:
            boundary = start + 1
        else:
            ideal = round(len(tokens) * cumulative_weight / total_weight)
            low = start + 1
            high = len(tokens) - remaining_cues
            candidates = range(low, high + 1)
            boundary = min(
                candidates,
                key=lambda end: abs(end - ideal) + (0 if re.search(r"[,;:!?….)\]]$", tokens[end - 1]) else 1.5)
            )
        chunks.append(" ".join(tokens[start:boundary]))
        start = boundary
    chunks.append(" ".join(tokens[start:]))
    return chunks


def translate_subtitles(input_path, output_path, model_dir, model_name, batch_size, allow_download=False):
    ext = os.path.splitext(input_path)[1].lower()
    if ext not in (".srt", ".vtt"):
        raise ValueError("Only .srt and .vtt subtitle files are supported")
    if not os.path.exists(input_path):
        raise FileNotFoundError(input_path)

    emit_progress(5, "model_ready")
    ensure_model(model_dir, model_name, allow_download=allow_download)
    import torch
    from transformers import MarianMTModel, MarianTokenizer

    tokenizer = MarianTokenizer.from_pretrained(model_dir, local_files_only=True)
    model = MarianMTModel.from_pretrained(model_dir, local_files_only=True)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = model.to(device)
    model.eval()

    with open(input_path, "r", encoding="utf-8-sig") as handle:
        content = handle.read()
    header, cues = parse_subtitle_blocks(content, ext)
    translatable = [
        (idx, re.sub(r"\s+", " ", str(cue.get("text") or "").strip()))
        for idx, cue in enumerate(cues)
        if str(cue.get("text") or "").strip()
    ]
    translation_groups = _build_translation_groups(translatable, cues)
    total = len(translation_groups)
    if total == 0:
        raise ValueError("No subtitle text found to translate")

    emit_progress(10, "translating")
    safe_batch_size = max(1, min(64, int(batch_size or 16)))
    for start in range(0, total, safe_batch_size):
        batch = translation_groups[start : start + safe_batch_size]
        texts = [" ".join(text for _, text in group) for group in batch]
        inputs = tokenizer(texts, return_tensors="pt", padding=True, truncation=True).to(device)
        with torch.no_grad():
            outputs = model.generate(**inputs)
        translations = tokenizer.batch_decode(outputs, skip_special_tokens=True)
        for group, translated in zip(batch, translations):
            cue_texts = [text for _, text in group]
            translated_cues = _split_translation_across_cues(translated, cue_texts)
            for (cue_idx, _original), translated_text in zip(group, translated_cues):
                cues[cue_idx]["text"] = translated_text
        done = min(start + safe_batch_size, total)
        progress = 10 + round((done / total) * 82)
        emit_progress(progress, f"translating {done}/{total}")

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as handle:
        handle.write(render_subtitles(header, cues, ext))
    emit_progress(100, "completed")


def main():
    parser = argparse.ArgumentParser(description="Translate SRT/VTT subtitles with a local Marian model.")
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--model-dir", required=True)
    parser.add_argument("--model-name", default=DEFAULT_MODEL_NAME)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--allow-download", action="store_true")
    args = parser.parse_args()
    translate_subtitles(args.input, args.output, args.model_dir, args.model_name, args.batch_size, args.allow_download)


if __name__ == "__main__":
    main()

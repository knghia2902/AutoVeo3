#!/usr/bin/env python3
"""Strip privacy-sensitive metadata from owned image and video files.

This tool is for privacy cleanup and normal re-export workflows. It does not
attempt to bypass AI-content detectors or remove provenance signals for
deceptive use.
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Iterable

from PIL import Image, ImageOps


IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"}
VIDEO_EXTS = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"}


def clean_image(src: Path, dst: Path, quality: int) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src) as image:
        image = ImageOps.exif_transpose(image)
        save_kwargs = {}

        suffix = dst.suffix.lower()
        if suffix in {".jpg", ".jpeg"}:
            if image.mode not in {"RGB", "L"}:
                image = image.convert("RGB")
            save_kwargs.update({"quality": quality, "optimize": True})
        elif suffix == ".png":
            save_kwargs.update({"optimize": True})
        elif suffix == ".webp":
            save_kwargs.update({"quality": quality, "method": 6})

        image.save(dst, **save_kwargs)


def clean_video(src: Path, dst: Path, mode: str) -> None:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError(
            "ffmpeg is required for video files. Install it with: brew install ffmpeg"
        )

    dst.parent.mkdir(parents=True, exist_ok=True)
    if mode == "copy":
        command = [
            ffmpeg,
            "-y",
            "-i",
            str(src),
            "-map_metadata",
            "-1",
            "-map_chapters",
            "-1",
            "-c",
            "copy",
            str(dst),
        ]
    else:
        command = [
            ffmpeg,
            "-y",
            "-i",
            str(src),
            "-map_metadata",
            "-1",
            "-map_chapters",
            "-1",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "20",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            str(dst),
        ]

    subprocess.run(command, check=True)


def output_path(src: Path, output: Path, root: Path | None) -> Path:
    if output.suffix:
        return output
    if root:
        relative = src.relative_to(root)
        return output / relative
    return output / src.name


def iter_inputs(paths: Iterable[Path], recursive: bool) -> Iterable[tuple[Path, Path | None]]:
    for path in paths:
        if path.is_dir():
            pattern = "**/*" if recursive else "*"
            for item in path.glob(pattern):
                if item.is_file():
                    yield item, path
        elif path.is_file():
            yield path, None


def scrub_file(src: Path, dst: Path, quality: int, video_mode: str) -> str:
    ext = src.suffix.lower()
    if ext in IMAGE_EXTS:
        clean_image(src, dst, quality)
        return "image"
    if ext in VIDEO_EXTS:
        clean_video(src, dst, video_mode)
        return "video"
    return "skipped"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Strip EXIF/software/encoder metadata from owned images and videos."
    )
    parser.add_argument("inputs", nargs="+", type=Path, help="File(s) or folder(s) to clean")
    parser.add_argument(
        "-o",
        "--output",
        type=Path,
        default=Path("cleaned"),
        help="Output file or folder. Defaults to ./cleaned",
    )
    parser.add_argument(
        "-r",
        "--recursive",
        action="store_true",
        help="When an input is a folder, process nested folders too",
    )
    parser.add_argument(
        "--quality",
        type=int,
        default=95,
        help="JPEG/WebP quality from 1-100. Defaults to 95",
    )
    parser.add_argument(
        "--video-mode",
        choices=["copy", "reencode"],
        default="copy",
        help="copy is fast and lossless; reencode is slower but rebuilds the container",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    if not 1 <= args.quality <= 100:
        print("--quality must be between 1 and 100", file=sys.stderr)
        return 2

    processed = 0
    skipped = 0
    failed = 0

    for src, root in iter_inputs(args.inputs, args.recursive):
        dst = output_path(src, args.output, root)
        try:
            result = scrub_file(src, dst, args.quality, args.video_mode)
        except Exception as exc:
            failed += 1
            print(f"FAIL {src}: {exc}", file=sys.stderr)
            continue

        if result == "skipped":
            skipped += 1
            continue

        processed += 1
        print(f"OK {result}: {src} -> {dst}")

    print(f"Done. processed={processed} skipped={skipped} failed={failed}")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())

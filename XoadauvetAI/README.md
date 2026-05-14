# XoadauvetAI Media Scrubber

Tool nay dung de lam sach metadata rieng tu trong anh/video ban so huu: EXIF,
GPS, ten phan mem, encoder tags va metadata container.

No khong duoc thiet ke de qua mat AI detector, go bo provenance/nhan dien AI
nham danh lua nguoi xem, hoac xoa watermark ma ban khong co quyen xoa.

## Cai dat

Python va Pillow da co trong moi truong hien tai. Neu muon xu ly video, cai
`ffmpeg`:

```bash
brew install ffmpeg
```

## Dung cho anh

```bash
python3 media_scrubber.py input.jpg -o cleaned
```

Xu ly nhieu file:

```bash
python3 media_scrubber.py a.jpg b.png c.webp -o cleaned
```

Xu ly ca thu muc:

```bash
python3 media_scrubber.py ./media -o ./cleaned --recursive
```

## Dung cho video

Nhanh, khong re-encode:

```bash
python3 media_scrubber.py input.mp4 -o cleaned --video-mode copy
```

Re-encode de tao lai container sach hon:

```bash
python3 media_scrubber.py input.mp4 -o cleaned --video-mode reencode
```

## Ghi chu

- Anh duoc mo va luu lai khong kem EXIF/metadata goc.
- Video dung `ffmpeg -map_metadata -1 -map_chapters -1`.
- File goc khong bi ghi de; ket qua nam trong thu muc output.

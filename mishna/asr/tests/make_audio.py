# -*- coding: utf-8 -*-
"""יוצר קובצי שמע לבדיקת מנוע התמלול: קריאת משניות ב-edge-tts (he-IL), ואז המרה ל-WAV 16kHz מונו.

שימוש:
  python make_audio.py <תיקיית_פלט>
הטקסטים נלקחים מ-C:/projects/mishna-yomit/sources/pesachim_10/mishnah_plain.txt (קריאה בלבד).
"""
import asyncio
import os
import re
import subprocess
import sys

import edge_tts

SRCS = [
    'C:/projects/mishna-yomit/sources/pesachim_10/mishnah_plain.txt',
    'C:/projects/mishna-yomit/sources/shabbat_12/mishnah_plain.txt',
    'C:/projects/mishna-yomit/sources/negaim_3/mishnah_plain.txt',
    'C:/projects/mishna-yomit/sources/pesachim_7/mishnah_plain.txt',
]
FFMPEG = 'C:/Users/יוסף שניידר/AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-8.1.2-full_build/bin/ffmpeg.exe'
VOICES = ['he-IL-AvriNeural', 'he-IL-HilaNeural']
N = 14


def read_lines(path):
    out = []
    with open(path, encoding='utf-8') as f:
        for line in f:
            line = re.sub(r'^\s*\d+\.\s*', '', line.strip())
            if len(line) > 25:
                out.append(line)
    return out


async def synth(text, voice, mp3_path):
    await edge_tts.Communicate(text, voice).save(mp3_path)


def to_wav16k(mp3_path, wav_path):
    subprocess.run([FFMPEG, '-y', '-loglevel', 'error', '-i', mp3_path, '-ac', '1', '-ar', '16000',
                    '-sample_fmt', 's16', wav_path], check=True)


async def main(out_dir):
    os.makedirs(out_dir, exist_ok=True)
    lines = []
    for src in SRCS:
        lines += read_lines(src)
    lines = lines[:N]
    for i, text in enumerate(lines):
        voice = VOICES[i % 2]
        base = os.path.join(out_dir, f'mishna_{i + 1:02d}')
        await synth(text, voice, base + '.mp3')
        to_wav16k(base + '.mp3', base + '.wav')
        with open(base + '.txt', 'w', encoding='utf-8') as f:
            f.write(text + '\n')
        print('ok', os.path.basename(base + '.wav'), voice, len(text))


if __name__ == '__main__':
    asyncio.run(main(sys.argv[1]))

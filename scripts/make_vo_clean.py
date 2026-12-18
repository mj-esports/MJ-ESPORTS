import argparse
import asyncio
import os
import subprocess
import tempfile
import edge_tts


async def list_indian_voices():
    """List all available hi-IN and kn-IN edge-tts voices."""
    voices = await edge_tts.list_voices()
    filtered = [
        v for v in voices
        if v.get("Locale", "").startswith("hi-IN") or v.get("Locale", "").startswith("kn-IN")
    ]
    filtered.sort(key=lambda v: (v.get("Locale", ""), v.get("ShortName", "")))
    print(f"{'Voice ID':<30} {'Locale':<10} {'Gender':<10} {'Style / Friendly Name'}")
    print("-" * 80)
    for v in filtered:
        print(
            f"{v.get('ShortName', ''):<30} "
            f"{v.get('Locale', ''):<10} "
            f"{v.get('Gender', ''):<10} "
            f"{v.get('FriendlyName', '')}"
        )


async def synthesize_raw(text: str, voice: str, rate: str, pitch: str, raw_path: str):
    communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate, pitch=pitch)
    await communicate.save(raw_path)


def polish_audio(raw_path: str, output_path: str):
    """Apply gentle EQ + loudness normalization without heavy metallic compression."""
    out_dir = os.path.dirname(os.path.abspath(output_path))
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)

    # Gentle highpass to clean sub-rumble + transparent EBU R128 loudness normalization
    audio_filter = "highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=11"
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-i", raw_path,
            "-af", audio_filter,
            "-ar", "48000",
            "-ac", "1",
            "-b:a", "192k",
            output_path,
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def main():
    parser = argparse.ArgumentParser(description="Clean Hindi/Kannada voiceover generator using edge-tts + gentle FFmpeg polish.")
    parser.add_argument("--text", type=str, help="Text to synthesize.")
    parser.add_argument("--voice", type=str, default="hi-IN-MadhurNeural", help="edge-tts voice ID (default: hi-IN-MadhurNeural).")
    parser.add_argument("--rate", type=str, default="+2%", help='Speaking rate adjustment (default: "+2%%").')
    parser.add_argument("--pitch", type=str, default="+0Hz", help='Pitch adjustment (default: "+0Hz").')
    parser.add_argument("--output", type=str, default="voiceover.mp3", help="Output MP3 file path.")
    parser.add_argument("--list-voices", action="store_true", help="List all available hi-IN and kn-IN edge-tts voices.")
    args = parser.parse_args()

    if args.list_voices:
        asyncio.run(list_indian_voices())
        return

    if not args.text:
        parser.error("--text is required unless --list-voices is specified.")

    with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tmp:
        raw_path = tmp.name

    try:
        asyncio.run(synthesize_raw(args.text, args.voice, args.rate, args.pitch, raw_path))
        polish_audio(raw_path, args.output)
        print(f"Saved clean voiceover -> {os.path.abspath(args.output)}")
    finally:
        if os.path.exists(raw_path):
            os.remove(raw_path)


if __name__ == "__main__":
    main()

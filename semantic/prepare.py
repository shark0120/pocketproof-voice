"""Download the optional encoder into the project. No credentials required."""
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen

REPO = "Xenova/paraphrase-multilingual-MiniLM-L12-v2"
REV = "2c4055b12046f11709e9df2c122e59ffbdc2f900"
CACHE = Path(__file__).resolve().parent / "weights"

if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True)
    with urlopen(f"https://huggingface.co/api/models/{REPO}/tree/{REV}/onnx") as response:
        entries = json.load(response)
    expected_hash = next(e["lfs"]["oid"] for e in entries if e["path"] == "onnx/model_quantized.onnx")
    for name in ["tokenizer.json", "onnx/model_quantized.onnx"]:
        target = CACHE / Path(name).name
        temp = target.with_suffix(".part")
        with urlopen(f"https://huggingface.co/{REPO}/resolve/{REV}/{name}?download=true", timeout=90) as src, temp.open("wb") as dst:
            while block := src.read(1024 * 1024):
                dst.write(block)
        if name.endswith("onnx"):
            with temp.open("rb") as downloaded:
                if hashlib.file_digest(downloaded, "sha256").hexdigest() != expected_hash:
                    raise RuntimeError("Downloaded ONNX checksum differs from the pinned repository")
        temp.replace(target)
        print(f"{target.name}  {target.stat().st_size:,} bytes")


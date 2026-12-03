"""Optional multilingual item-family encoder, served only on IPv4 loopback."""
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

CACHE = Path(__file__).resolve().parent / "weights"
ANCHORS = {
    "pack": ["I misplaced my backpack.", "A bag worn on my back with space for school books.",
             "我把課本裝進去、出門時揹在背上的袋子。", "我的後背包遺失了。"],
    "flask": ["I lost my insulated water bottle.", "A reusable container for hot drinks.",
              "一個用來盛裝飲料、可以保溫的容器。", "我遺失了隨身水壺。"],
    "other": ["I lost my phone.", "Something to shield me from the rain.", "A ticket, keys or a wallet.",
              "我遺失了門票。", "鑰匙、手機或錢包。", "用來遮雨的東西。"],
}

class Encoder:
    def __init__(self):
        self.tokenizer = Tokenizer.from_file(str(CACHE / "tokenizer.json"))
        self.tokenizer.enable_truncation(max_length=96)
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        self.model = ort.InferenceSession(str(CACHE / "model_quantized.onnx"), options, providers=["CPUExecutionProvider"])
        self.anchors = {kind: np.stack([self.embed(line) for line in lines]) for kind, lines in ANCHORS.items()}

    def embed(self, text):
        enc = self.tokenizer.encode(text)
        values = {"input_ids": enc.ids, "attention_mask": enc.attention_mask, "token_type_ids": enc.type_ids}
        inputs = {node.name: np.asarray([values[node.name]], dtype=np.int64) for node in self.model.get_inputs()}
        tokens = self.model.run(None, inputs)[0][0]
        vector = np.average(tokens, axis=0, weights=enc.attention_mask)
        return vector / max(np.linalg.norm(vector), 1e-9)

    def classify(self, text):
        vector = self.embed(text)
        scores = sorted(((float(np.max(anchors @ vector)), kind) for kind, anchors in self.anchors.items()), reverse=True)
        (best, kind), (second, _) = scores[:2]
        return kind if best >= .53 and best - second >= .10 else None

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # Avoid logging caller transcripts or request metadata.

    def do_POST(self):
        if self.path != "/classify" or self.headers.get("Origin") or self.headers.get_content_type() != "application/json":
            return self.send_error(403)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 8192:
                return self.send_error(413)
            value = json.loads(self.rfile.read(size)).get("text")
            if not isinstance(value, str) or not 0 < len(value) <= 1200:
                return self.send_error(400)
        except (ValueError, AttributeError):
            return self.send_error(400)
        body = json.dumps({"kind": self.server.encoder.classify(value)}).encode()
        self.send_response(200)
        self.send_header("Content-Type","application/json")
        self.send_header("Content-Length",str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (ConnectionError, BrokenPipeError):
            pass

if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=3061)
    args = parser.parse_args()
    encoder = Encoder()
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.encoder = encoder
        print(f"Ready on 127.0.0.1:{server.server_port}", flush=True)
        server.serve_forever()


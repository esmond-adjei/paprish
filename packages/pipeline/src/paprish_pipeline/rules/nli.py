"""A small entailment model on the CPU: does the quoted text say what a map point says?"""

import json
import sys
from functools import cache
from pathlib import Path

import httpx2
import numpy as np
import onnxruntime as ort  # type: ignore[import-untyped]
from tokenizers import Tokenizer

MAX_TOKENS = 512
MODEL_FOLDER = "nli-deberta-v3-base"
# cross-encoder/nli-deberta-v3-base (Apache-2.0), pinned; the int8 build for AVX2 CPUs is 244 MB.
SOURCE = "https://huggingface.co/cross-encoder/nli-deberta-v3-base/resolve/6c749ce3425cd33b46d187e45b92bbf96ee12ec7"
FILES = {"config.json": "config.json", "tokenizer.json": "tokenizer.json", "model.onnx": "onnx/model_quint8_avx2.onnx"}


class Entailment:
    """Scores (premise, hypothesis) pairs: the chance the premise entails the hypothesis, and that it contradicts it."""

    def __init__(self, folder: Path) -> None:
        labels = json.loads((folder / "config.json").read_text())["id2label"]
        self.entails = next(int(i) for i, name in labels.items() if name == "entailment")
        self.contradicts = next(int(i) for i, name in labels.items() if name == "contradiction")
        self.tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json"))
        self.tokenizer.enable_truncation(MAX_TOKENS, strategy="only_first")
        model = next(folder.glob("*.onnx"))
        options = ort.SessionOptions()
        options.log_severity_level = 3
        self.session = ort.InferenceSession(str(model), options, providers=["CPUExecutionProvider"])
        self.inputs = {i.name for i in self.session.get_inputs()}

    def __call__(self, pairs: list[tuple[str, str]]) -> list[tuple[float, float]]:
        # One pair at a time: padding shifts this quantized model's scores, and unpadded runs are faster anyway.
        out = []
        for premise, hypothesis in pairs:
            ids = np.array([self.tokenizer.encode(premise, hypothesis).ids], dtype=np.int64)
            feed = {"input_ids": ids, "attention_mask": np.ones_like(ids), "token_type_ids": np.zeros_like(ids)}
            logits = self.session.run(None, {k: v for k, v in feed.items() if k in self.inputs})[0][0]
            probs = np.exp(logits - logits.max())
            probs /= probs.sum()
            out.append((float(probs[self.entails]), float(probs[self.contradicts])))
        return out


@cache
def load(folder: Path) -> Entailment | None:
    """The model in `folder`, or None when it has not been downloaded."""
    if not (folder / "tokenizer.json").exists() or not any(folder.glob("*.onnx")):
        return None
    return Entailment(folder)


def download(folder: Path) -> None:
    """Fetches the model files that are missing from `folder`."""
    folder.mkdir(parents=True, exist_ok=True)
    with httpx2.Client(follow_redirects=True, timeout=60) as client:
        for name, path in FILES.items():
            target = folder / name
            if target.exists():
                continue
            print(f"Downloading {path}", flush=True)
            partial = target.with_suffix(".part")
            with client.stream("GET", f"{SOURCE}/{path}") as response, partial.open("wb") as out:
                response.raise_for_status()
                for chunk in response.iter_bytes(1 << 20):
                    out.write(chunk)
            partial.replace(target)


if __name__ == "__main__":
    download(Path(sys.argv[1]) / MODEL_FOLDER)

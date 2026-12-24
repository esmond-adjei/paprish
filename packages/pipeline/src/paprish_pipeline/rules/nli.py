"""A small entailment model on the CPU: does the quoted text say what a map point says?"""

import json
import sys
from functools import cache
from pathlib import Path

import numpy as np
import onnxruntime as ort  # type: ignore[import-untyped]
from tokenizers import Tokenizer

from paprish_pipeline.onnx import fetch, options

MAX_TOKENS = 512
MODEL_FOLDER = "nli-deberta-v3-base"
# cross-encoder/nli-deberta-v3-base (Apache-2.0), pinned; the int8 build for AVX2 CPUs is 244 MB.
SOURCE = "https://huggingface.co/cross-encoder/nli-deberta-v3-base/resolve/6c749ce3425cd33b46d187e45b92bbf96ee12ec7"
FILES = {
    "config.json": ("config.json", "897e756eb59d3183adb505952e7910e7cbc7750a43f3b3747a96b688d2b02a47"),
    "tokenizer.json": ("tokenizer.json", "5124ef2ead1a10a717703bc436de7f353da76d6340e4587719b42b1693707964"),
    "model.onnx": ("onnx/model_quint8_avx2.onnx", "36784d97274ef019db9f54fd16812f9a460e787703658b0f3b2200999692680b"),
}


class Entailment:
    """Scores (premise, hypothesis) pairs: the chance the premise entails the hypothesis, and that it contradicts it."""

    def __init__(self, folder: Path) -> None:
        labels = json.loads((folder / "config.json").read_text())["id2label"]
        self.entails = next(int(i) for i, name in labels.items() if name == "entailment")
        self.contradicts = next(int(i) for i, name in labels.items() if name == "contradiction")
        self.tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json"))
        self.tokenizer.enable_truncation(MAX_TOKENS, strategy="only_first")
        model = next(folder.glob("*.onnx"))
        self.session = ort.InferenceSession(str(model), options(0.5), providers=["CPUExecutionProvider"])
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
    for name, (path, sha256) in FILES.items():
        if not (folder / name).exists():
            print(f"Downloading {path}", flush=True)
            fetch(f"{SOURCE}/{path}", folder / name, sha256)


if __name__ == "__main__":
    download(Path(sys.argv[1]) / MODEL_FOLDER)

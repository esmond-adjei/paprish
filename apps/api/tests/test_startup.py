import subprocess
import sys


def test_starting_the_api_leaves_the_model_sdks_unloaded() -> None:
    # They take about 1.5 s to import, which every launch of the desktop app would wait for.
    code = "import sys, paprish_api.main; print(sorted({'anthropic', 'openai'} & set(sys.modules)))"
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True)
    assert out.stdout.strip() == "[]"

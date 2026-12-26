#!/usr/bin/env python3
"""Stops private files, keys and contact details from getting into Git.

python3 scripts/check_private.py            everything Git tracks or has staged
python3 scripts/check_private.py --history  every version ever committed as well

It never prints what it found, only where.
"""

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BAD_NAMES = re.compile(
    r"(^|/)\.env($|\.(?!example$))|\.(db|sqlite3?|pem|key|p12)(-\w+)?$|(^|/)(node_modules|\.venv)/"
)
PATTERNS = {
    "an Anthropic key": re.compile(rb"sk-ant-[A-Za-z0-9_-]{20,}"),
    "a private key": re.compile(rb"-----BEGIN [A-Z ]*PRIVATE KEY"),
    "a GitHub token": re.compile(rb"\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,})"),
    "a RentCast key": re.compile(rb"RENTCAST_API_KEY[ \t]*=[ \t]*[\"']?[0-9A-Za-z]{16,}"),
}
EMAIL = re.compile(rb"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")
OK_EMAIL = re.compile(rb"@([\w-]+\.)*(example(\.(com|org|net))?|test|invalid|users\.noreply\.github\.com)$|^git@github\.com$")
# Package lists name their authors' addresses and hold long random-looking text.
SKIP_EMAILS = {"frontend/package-lock.json"}


def git(*args: str) -> bytes:
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True).stdout


def local_secrets() -> list[tuple[str, bytes]]:
    """The real values in this computer's .env, so an exact copy is always caught."""
    try:
        lines = (ROOT / ".env").read_text().splitlines()
    except FileNotFoundError:
        return []
    pairs = [line.split("=", 1) for line in lines if "=" in line and not line.startswith("#")]
    private = re.compile(r"KEY|CONTACT|TOKEN|SECRET|PASSWORD")
    values = [(name.strip(), value.strip().strip("\"'")) for name, value in pairs]
    return [(n, v.encode()) for n, v in values if private.search(n) and len(v) >= 6]


def main() -> int:
    blobs: dict[str, str] = {}
    problems = []
    names = {n for n in git("ls-files", "-z").decode().split("\0") if n}
    for line in git("ls-files", "-s").decode().splitlines():
        info, name = line.split("\t", 1)
        blobs[info.split()[1]] = name
    if "--history" in sys.argv:
        for line in git("rev-list", "--objects", "--all").decode().splitlines():
            sha, _, name = line.partition(" ")
            if name:
                names.add(name)
                blobs.setdefault(sha, name)
    problems += [f"{name}: private file" for name in sorted(names) if BAD_NAMES.search(name)]

    secrets = local_secrets()
    for sha, name in blobs.items():
        if git("cat-file", "-t", sha).strip() != b"blob":
            continue
        data = git("cat-file", "blob", sha)
        problems += [f"{name}: looks like {what}" for what, p in PATTERNS.items() if p.search(data)]
        problems += [f"{name}: contains {key} from .env" for key, v in secrets if v in data]
        if name not in SKIP_EMAILS and any(not OK_EMAIL.search(e) for e in EMAIL.findall(data)):
            problems.append(f"{name}: contains an email address")

    for problem in problems:
        print(problem)
    print(f"Checked {len(blobs)} files: " + (f"{len(problems)} problems" if problems else "clean"))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())

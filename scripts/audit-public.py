"""Report possible personal paths and credentials without printing matched values."""
import re
import subprocess
from urllib.parse import urlsplit

patterns = {
    "local file URL": r"(?i)\bfile:/+[a-z0-9]",
    "Windows absolute user or project path": r"(?i)(?:\b[A-Z]:[\\/](?:Users|AI|Projects|Documents|Desktop|Downloads|AppData|OneDrive|Repos|GitHub)\b)",
    "Unix home or desktop path": r"(?i)(?:/Users/|/home/|/mnt/[a-z]/Users/)[\w.-]+/",
    "private tailnet": r"(?i)\b[a-z0-9.-]+\.ts\.net\b",
    "private LAN HTTP URL": r"(?i)https?://(?:192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[789]\d|1[01]\d|12[0-7])\.)\d{1,3}(?:\.\d{1,3})?",
    "private key": r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----",
    "GitHub credential": r"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b",
    "AWS access key": r"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b",
    "API credential": r"(?i)\b(?:sk-(?:proj-)?[a-z0-9_-]{24,}|AIza[a-z0-9_-]{35}|hf_[a-z0-9]{30,})\b",
    "hardcoded credential": r"""(?i)\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|secret[_-]?key)\s*[:=]\s*['"][A-Za-z0-9_./+=-]{16,}['"]""",
}
regex = {name: re.compile(pattern) for name, pattern in patterns.items()}
objects = subprocess.check_output(["git", "rev-list", "--objects", "--all"], text=True).splitlines()
p = subprocess.Popen(["git", "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
findings, hosts, blobs, skipped = set(), set(), 0, 0
for obj in objects:
    sha, _, path = obj.partition(" ")
    if not path:
        continue
    p.stdin.write((sha + "\n").encode())
    p.stdin.flush()
    header = p.stdout.readline().split()
    if len(header) != 3:
        raise RuntimeError("Unexpected git object")
    raw = p.stdout.read(int(header[2]))
    p.stdout.read(1)
    if header[1] != b"blob":
        continue
    blobs += 1
    if b"\0" in raw:
        skipped += 1
        if not re.search(r"\.(gif|jpg|jpeg|png|webp|mp4|ico)$", path, re.I):
            findings.add(("unexpected binary", path))
        continue
    data = raw.decode("utf-8", errors="replace")
    # The scanner itself contains credential-pattern examples, not credentials.
    if path != "scripts/audit-public.py":
        for name, pattern in regex.items():
            if pattern.search(data):
                findings.add((name, path))
    for url in re.findall(r"""https?://[^\s<>'"()\x60]+""", data):
        try:
            host = urlsplit(url).hostname
            if host:
                hosts.add(host)
        except ValueError:
            pass
p.stdin.close()
p.wait()
print("AUDIT_HISTORY_BLOBS", blobs, "BINARY_MEDIA_SKIPPED", skipped)
print("AUDIT_HOSTS", ", ".join(sorted(hosts)))
for kind, path in sorted(findings):
    print("AUDIT_FINDING", kind, path)
print("AUDIT_FINDINGS", len(findings))
if findings:
    raise SystemExit("Potential private material requires review before deployment")

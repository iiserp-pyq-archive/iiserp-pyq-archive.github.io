"""Build manifest.json for the website from a checkout of the pyq_files repo.

Usage: python scripts/generate_manifest.py <path-to-pyq_files> [output.json]

Reads blobs straight from git (HEAD), so it gives the same result whether or
not the Git LFS content has been downloaded. For LFS files the real size is
taken from the pointer; files committed without LFS (e.g. uploads made through
the GitHub Contents API) are marked "lfs": false so the site can serve them
from raw.githubusercontent.com instead of media.githubusercontent.com.
"""
import json
import subprocess
import sys

LFS_HEADER = b"version https://git-lfs.github.com/spec/v1"
POINTER_MAX = 1024  # LFS pointers are ~130 bytes


def git(repo, *args, **kw):
    return subprocess.run(["git", "-C", repo, *args], check=True, capture_output=True, **kw).stdout


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    repo = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else "manifest.json"

    commit = git(repo, "rev-parse", "HEAD").decode().strip()

    # Each entry: "<mode> blob <sha> <size>\t<path>", NUL-separated
    entries = []
    for rec in git(repo, "ls-tree", "-r", "-l", "-z", "HEAD").split(b"\0"):
        if not rec:
            continue
        meta, path = rec.split(b"\t", 1)
        _, kind, sha, size = meta.split()
        path = path.decode("utf-8", "surrogateescape")
        if kind != b"blob" or any(seg.startswith(".") for seg in path.split("/")):
            continue
        if path == "manifest.json":
            continue
        entries.append((path, sha.decode(), int(size)))

    # Read the small blobs (possible LFS pointers) in one cat-file batch
    small = [sha for _, sha, size in entries if size <= POINTER_MAX]
    pointers = {}
    if small:
        data = git(repo, "cat-file", "--batch", input=("\n".join(small) + "\n").encode())
        i = 0
        while i < len(data):
            nl = data.index(b"\n", i)
            sha, _, size = data[i:nl].split()
            size = int(size)
            body = data[nl + 1:nl + 1 + size]
            i = nl + 1 + size + 1  # trailing newline after each object
            if body.startswith(LFS_HEADER):
                for line in body.splitlines():
                    if line.startswith(b"size "):
                        pointers[sha.decode()] = int(line[5:])

    files = []
    for path, sha, size in sorted(entries):
        if sha in pointers:
            files.append({"path": path, "size": pointers[sha], "lfs": True})
        else:
            files.append({"path": path, "size": size, "lfs": False})

    with open(out, "w", encoding="utf-8") as f:
        json.dump({"count": len(files), "commit": commit, "files": files}, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print(f"Indexed {len(files)} files from {commit[:7]} -> {out}")


if __name__ == "__main__":
    main()

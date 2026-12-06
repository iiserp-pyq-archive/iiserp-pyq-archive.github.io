import json
import os

ROOT = "papers"
files = []

for dirpath, dirnames, filenames in os.walk(ROOT):
    dirnames.sort()
    for name in sorted(filenames):
        if not name.lower().endswith(".pdf"):
            continue
        full = os.path.join(dirpath, name)
        rel = os.path.relpath(full, ROOT).replace(os.sep, "/")
        files.append({"path": rel, "size": os.path.getsize(full)})

with open("manifest.json", "w", encoding="utf-8") as f:
    json.dump({"count": len(files), "files": files}, f, indent=1, ensure_ascii=False)

print(f"Indexed {len(files)} PDFs")
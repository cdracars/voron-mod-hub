"""Embed a pinned VoronUsers catalog and verified README paths in the prototype.

Usage: python prototypes/snapshot.py PATH_TO_VORONUSERS_GIT_REPOSITORY
"""

import json
import re
import subprocess
import sys
from pathlib import Path


SOURCE = "8e5067f4f6457da8a552983dd210ec48c40be2ca"
FOLDERS = {"printer_mods": "Current", "legacy_printers/printer_mods": "Legacy",
           "orphaned_mods": "Orphaned"}


def git(*args):
    return subprocess.check_output(["git", "-C", sys.argv[1], *args], encoding="utf-8")


def catalog(folder, section, folders, readmes, images):
    creator = ""
    headers = []
    for line in git("show", f"{SOURCE}:{folder}/README.md").splitlines():
        if not line.startswith("|"):
            continue
        cells = [cell.strip() for cell in line.strip("|").split("|")]
        if cells[1] == "Mod title":
            headers = cells
            continue
        match = re.fullmatch(r"\[([^\]]+)\]\(([^)]+)\)", cells[1])
        if not headers or not match:
            continue
        creator = cells[0] or creator
        title, relative = match.groups()
        path = f"{folder}/{relative.removeprefix('./')}"
        if "Printer compatibility" in headers:
            listed = re.split(r"\s*[,/]\s*", cells[3])
            excluded = []
        else:
            flags = list(zip(headers[3:], cells[3:]))
            listed = [name for name, value in flags if "heavy_check_mark" in value or "✓" in value]
            excluded = [name for name, value in flags if ":x:" in value or "✗" in value]
        yield [title, creator, cells[2], path, [name for name in listed if name],
               excluded, readmes.get(path, ""), images.get(path, ""),
               cells[4] if "Last Changed" in headers else "", section, path in folders]


def main():
    prototype = Path(__file__).with_name("discovery.html")
    previous = json.loads((prototype.parent.parent / "public/mods.json").read_text(encoding="utf-8"))
    images = {mod["repoPath"]: mod["image"] for mod in previous["mods"]
              if mod.get("repoPath") and mod.get("image", "").startswith("https://")}
    folders = set()
    readmes = {}
    for entry in git("-c", "core.quotepath=false", "ls-tree", "-rt", SOURCE).splitlines():
        metadata, path = entry.split("\t", 1)
        kind = metadata.split()[1]
        if kind == "tree":
            folders.add(path)
        if kind == "blob" and Path(path).name.lower() == "readme.md":
            readmes[Path(path).parent.as_posix()] = Path(path).name
    mods = [mod for folder, section in FOLDERS.items()
            for mod in catalog(folder, section, folders, readmes, images)]
    snapshot = json.dumps({"source": SOURCE, "mods": mods}, ensure_ascii=False, separators=(",", ":"))
    html = prototype.read_text(encoding="utf-8")
    start = html.index('<script id="snapshot" type="application/json">')
    start = html.index(">", start) + 1
    end = html.index("</script>", start)
    prototype.write_text(html[:start] + snapshot.replace("<", "\\u003c") + html[end:], encoding="utf-8")
    print(f"Embedded {len(mods)} mods with {sum(bool(mod[6]) for mod in mods)} verified README paths and "
          f"{sum(not mod[10] for mod in mods)} missing source folders")


if __name__ == "__main__":
    main()

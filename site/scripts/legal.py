#!/usr/bin/env python3
"""Turns a legal text, as Google Drive gives a Google Doc in Markdown, into the site's src/legal/<name>.json.

Usage: python3 scripts/legal.py <name> <file.md>     name is rules, terms or privacy
Prints what changed from the current file, then writes it.

The JSON is a list of [kind, label, text]: kind is h1, h2, p or li; label is a paragraph's leading bold words.
"""
import difflib
import json
import re
import sys
from pathlib import Path

name, source = sys.argv[1], sys.argv[2]
target = Path(__file__).resolve().parent.parent / "src" / "legal" / f"{name}.json"

# Drive writes a bold lead-in that follows a line break as "**  " on one line and "Label.** text" on the next.
text = re.sub(r"(?m)^\*\*[ \t]*\n", "**", Path(source).read_text(encoding="utf-8"))
paras = []
for line in text.split("\n"):
    bullet = line.startswith("  - ")
    line = line.strip()
    if not line:
        continue
    line = re.sub(r"\\([\\`*_{}\[\]()#+\-.!$~|>])", r"\1", line)
    if m := re.fullmatch(r"(#{1,2}) \**(.*?)\**", line):
        paras.append(["h1" if len(m[1]) == 1 else "h2", "", m[2].strip()])
    elif bullet:
        paras.append(["li", "", line[2:].replace("**", "").strip()])
    elif m := re.match(r"\*\*(.+?)\*\*\s*(.*)", line):
        paras.append(["p", m[1].strip(), m[2].replace("**", "").strip()])
    else:
        paras.append(["p", "", line.replace("**", "")])

show = lambda ps: [f"{k} | {label} | {body}" for k, label, body in ps]
old = json.loads(target.read_text(encoding="utf-8")) if target.exists() else []
for d in difflib.unified_diff(show(old), show(paras), "site", "doc", lineterm="", n=0):
    print(d)
target.write_text("[\n" + ",\n".join(json.dumps(p, ensure_ascii=False) for p in paras) + "\n]\n", encoding="utf-8")
print(f"{name}: {len(paras)} paragraphs written")

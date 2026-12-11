"""Convert the Milestone 2 documentation (Markdown + plain-text evidence) to PDF.

Markdown -> styled HTML (python-markdown: tables, fenced code, TOC) -> PDF via
headless Chrome/Edge (--print-to-pdf). ```mermaid blocks are rendered as
diagrams by mermaid.js. Plain .txt evidence files are rendered verbatim.

Usage: python md_to_pdf.py <docs_dir> <out_dir> [extra files...]
(needs the `markdown` package on PYTHONPATH and Chrome or Edge installed)
"""
import html
import os
import re
import subprocess
import sys
import tempfile

import markdown

BROWSERS = [r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"]

CSS = """
@page { size: A4; margin: 16mm 14mm 16mm 14mm; }
body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 10.5pt; line-height: 1.45; color: #111; }
h1 { font-size: 20pt; border-bottom: 2px solid #c0392b; padding-bottom: 4px; }
h2 { font-size: 15pt; margin-top: 18pt; border-bottom: 1px solid #ddd; padding-bottom: 2px; }
h3 { font-size: 12.5pt; margin-top: 14pt; }
h1, h2, h3 { page-break-after: avoid; }
table { border-collapse: collapse; width: 100%; margin: 8pt 0; font-size: 9pt; page-break-inside: auto; }
tr { page-break-inside: avoid; }
th, td { border: 1px solid #bbb; padding: 3pt 5pt; vertical-align: top; text-align: left; overflow-wrap: break-word; }
td code, th code { white-space: normal; overflow-wrap: anywhere; }
th { background: #f2f2f2; }
code { font-family: Consolas, 'Courier New', monospace; font-size: 8.8pt; background: #f4f4f4; padding: 0 2px; }
pre { background: #f6f6f6; border: 1px solid #ddd; padding: 6pt; font-size: 8.3pt; white-space: pre-wrap; word-break: break-word; }
pre code { background: none; padding: 0; }
blockquote { border-left: 3px solid #c0392b; margin-left: 0; padding-left: 8pt; color: #333; }
a { color: #1a5fb4; text-decoration: none; }
.mermaid { text-align: center; margin: 10pt 0; }
.doc-footer { margin-top: 18pt; font-size: 8pt; color: #777; border-top: 1px solid #ddd; padding-top: 4pt; }
"""

MERMAID = '<script src="https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js"></script><script>mermaid.initialize({startOnLoad:true, theme:"neutral"});</script>'


def md_html(text):
    # keep ```mermaid blocks as raw diagram markup
    blocks = []

    def stash(m):
        blocks.append(m.group(1))
        return f"\n\nMERMAIDBLOCK{len(blocks) - 1}\n\n"
    text = re.sub(r"```mermaid\s*\n(.*?)```", stash, text, flags=re.S)
    body = markdown.markdown(text, extensions=["tables", "fenced_code", "toc", "sane_lists"])
    for i, b in enumerate(blocks):
        body = body.replace(f"<p>MERMAIDBLOCK{i}</p>", f'<div class="mermaid">{html.escape(b)}</div>')
    # links to sibling .md files point at the PDF versions
    body = re.sub(r'href="([^"#:]+)\.md(#[^"]*)?"', r'href="\1.pdf\2"', body)
    return body, bool(blocks)


def render(src, out_pdf, title):
    raw = open(src, encoding="utf-8").read()
    if src.lower().endswith(".md"):
        body, has_mermaid = md_html(raw)
    else:
        body, has_mermaid = f"<h1>{html.escape(title)}</h1><pre>{html.escape(raw)}</pre>", False
    page = (f"<!doctype html><html><head><meta charset='utf-8'><title>{html.escape(title)}</title>"
            f"<style>{CSS}</style>{MERMAID if has_mermaid else ''}</head><body>{body}"
            f"<div class='doc-footer'>BikErGang — Milestone 2 documentation · source: {html.escape(os.path.basename(src))}</div>"
            "</body></html>")
    with tempfile.NamedTemporaryFile("w", suffix=".html", delete=False, encoding="utf-8") as f:
        f.write(page)
        tmp = f.name
    browser = next(b for b in BROWSERS if os.path.exists(b))
    args = [browser, "--headless=new", "--disable-gpu", "--no-pdf-header-footer",
            f"--print-to-pdf={out_pdf}", "--virtual-time-budget=8000" if has_mermaid else "--virtual-time-budget=1500",
            "file:///" + tmp.replace("\\", "/")]
    subprocess.run(args, check=True, capture_output=True, timeout=120)
    os.unlink(tmp)
    return os.path.getsize(out_pdf)


def main():
    docs, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    srcs = []
    for root, _, files in os.walk(docs):
        if os.path.abspath(root).startswith(os.path.abspath(out)) or os.sep + "tools" in root:
            continue
        srcs += [os.path.join(root, f) for f in files if f.lower().endswith((".md", ".txt"))]
    srcs += sys.argv[3:]
    for s in sorted(srcs):
        rel = os.path.relpath(s, docs) if os.path.abspath(s).startswith(os.path.abspath(docs)) else os.path.basename(s)
        name = os.path.splitext(rel.replace(os.sep, "__"))[0] + ".pdf"
        size = render(s, os.path.join(out, name), os.path.splitext(os.path.basename(s))[0])
        print(f"{name:60s} {size // 1024:5d} KB")


if __name__ == "__main__":
    main()

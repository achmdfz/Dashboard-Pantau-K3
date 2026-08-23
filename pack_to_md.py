#!/usr/bin/env python3
"""
pack_to_md.py - Package codebase into a single AI-ready Markdown document.

Features:
- Generates directory tree
- Smart exclusion of binaries, build artifacts, lockfiles, and media
- File-by-file syntax highlighted blocks
- AI Context prompt / preamble header
- Token and line count estimations
- CLI options for customizable output
"""

import os
import sys
import argparse
from pathlib import Path

# Fix Windows console UTF-8 output if necessary
if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding='utf-8')
        sys.stderr.reconfigure(encoding='utf-8')
    except Exception:
        pass

DEFAULT_IGNORE_DIRS = {
    '.git', 'node_modules', '__pycache__', 'dist', 'build', '.gemini', 
    '.vscode', '.idea', 'storage_snapshots', 'storage_pelanggaran', 
    'scratch', 'venv', '.venv', 'env', '.cache', 'coverage', '.next'
}

DEFAULT_IGNORE_EXTS = {
    # Binaries & Media
    '.png', '.jpg', '.jpeg', '.gif', '.ico', '.svg', '.webp',
    '.mp4', '.avi', '.mov', '.mkv', '.mp3', '.wav',
    '.ttf', '.woff', '.woff2', '.eot',
    # Executables & Binaries
    '.pyc', '.pyo', '.pyd', '.so', '.dll', '.dylib', '.exe',
    '.bin', '.dat', '.db', '.sqlite', '.sqlite3',
    # ML Weights & Large models
    '.pt', '.pth', '.onnx', '.weights', '.h5', '.tflite', '.bin',
    # Logs & Lock files
    '.log', '.lock',
    # Archives
    '.zip', '.tar', '.gz', '.7z', '.rar',
    # PDFs & Office
    '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx'
}

DEFAULT_IGNORE_FILES = {
    'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 
    'bun.lockb', '.DS_Store', 'Thumbs.db', '.env', '.env.local'
}

LANG_MAP = {
    '.js': 'javascript',
    '.jsx': 'jsx',
    '.ts': 'typescript',
    '.tsx': 'tsx',
    '.py': 'python',
    '.html': 'html',
    '.css': 'css',
    '.scss': 'scss',
    '.json': 'json',
    '.md': 'markdown',
    '.yaml': 'yaml',
    '.yml': 'yaml',
    '.sh': 'bash',
    '.bash': 'bash',
    '.bat': 'batch',
    '.ps1': 'powershell',
    '.sql': 'sql',
    '.dockerfile': 'dockerfile',
    '.toml': 'toml',
    '.ini': 'ini',
    '.conf': 'nginx'
}


def build_ascii_tree(dir_path: Path, ignore_dirs: set, prefix: str = "") -> list:
    """Recursively builds an ASCII directory tree."""
    tree_lines = []
    try:
        entries = sorted(
            [e for e in dir_path.iterdir() if e.name not in ignore_dirs and not e.name.startswith('.git')],
            key=lambda e: (not e.is_dir(), e.name.lower())
        )
    except PermissionError:
        return tree_lines

    total = len(entries)
    for index, entry in enumerate(entries):
        is_last = (index == total - 1)
        connector = "+-- " if is_last else "|-- "
        tree_lines.append(f"{prefix}{connector}{entry.name}{'/' if entry.is_dir() else ''}")
        if entry.is_dir():
            sub_prefix = f"{prefix}{'    ' if is_last else '|   '}"
            tree_lines.extend(build_ascii_tree(entry, ignore_dirs, sub_prefix))
    return tree_lines


def collect_files(root_path: Path, ignore_dirs: set, ignore_exts: set, ignore_files: set, max_size_kb: int, self_scripts: set):
    """Walks directory and collects eligible code/text files."""
    collected = []
    for root, dirs, files in os.walk(root_path):
        dirs[:] = [d for d in dirs if d not in ignore_dirs]
        
        for file in sorted(files):
            if file in ignore_files or file in self_scripts:
                continue
            
            ext = os.path.splitext(file)[1].lower()
            if ext in ignore_exts:
                continue
            
            full_path = Path(root) / file
            rel_path = full_path.relative_to(root_path)

            try:
                size_bytes = full_path.stat().st_size
                size_kb = size_bytes / 1024
                if size_kb > max_size_kb:
                    continue
                collected.append((full_path, rel_path, size_bytes, ext))
            except Exception:
                continue
    return collected


def main():
    parser = argparse.ArgumentParser(description="Package codebase into an AI-ready Markdown document.")
    parser.add_argument("-o", "--output", default="codebase_ai_context.md", help="Output markdown filename (default: codebase_ai_context.md)")
    parser.add_argument("-d", "--dir", default=".", help="Root directory to scan (default: .)")
    parser.add_argument("--max-size-kb", type=int, default=500, help="Max file size in KB to include (default: 500)")
    parser.add_argument("--title", default="Codebase Context & Architecture Reference", help="Title for the markdown document")
    parser.add_argument("--prompt", default=(
        "You are an expert AI software engineer analyzing this codebase. "
        "Below is the complete project directory structure and source code. "
        "Use this context to answer questions, propose improvements, write tests, or refactor features."
    ), help="System prompt / AI instruction preamble")
    parser.add_argument("--no-tree", action="store_true", help="Omit directory tree")

    args = parser.parse_args()
    root_path = Path(args.dir).resolve()
    out_file = Path(args.output).resolve()
    
    self_scripts = {'pack_to_md.py', 'pack_for_notebooklm.py', out_file.name}

    print(f"[+] Scanning codebase at: {root_path}")
    files_to_pack = collect_files(
        root_path,
        DEFAULT_IGNORE_DIRS,
        DEFAULT_IGNORE_EXTS,
        DEFAULT_IGNORE_FILES,
        args.max_size_kb,
        self_scripts
    )

    total_files = len(files_to_pack)
    total_bytes = sum(f[2] for f in files_to_pack)
    total_lines = 0

    print(f"[+] Packaging {total_files} files (~{total_bytes / 1024:.1f} KB)...")

    with open(out_file, "w", encoding="utf-8") as out:
        # Preamble & Metadata
        out.write(f"# {args.title}\n\n")
        out.write(f"> **AI Context Note**: {args.prompt}\n\n")
        out.write("## Codebase Statistics\n\n")
        out.write(f"- **Total Files Processed**: {total_files}\n")
        out.write(f"- **Total Estimated Raw Size**: {total_bytes / 1024:.2f} KB\n\n")

        # Directory Tree
        if not args.no_tree:
            out.write("## Project Directory Tree\n\n```text\n")
            out.write(f"{root_path.name}/\n")
            tree_lines = build_ascii_tree(root_path, DEFAULT_IGNORE_DIRS)
            out.write("\n".join(tree_lines))
            out.write("\n```\n\n")

        # Table of Contents
        out.write("## Table of Contents\n\n")
        for _, rel_path, size_bytes, _ in files_to_pack:
            posix_path = rel_path.as_posix()
            anchor = posix_path.lower().replace('/', '').replace('.', '').replace(' ', '-').replace('_', '-')
            out.write(f"- [`{posix_path}`](#file-{anchor}) ({size_bytes / 1024:.1f} KB)\n")
        out.write("\n---\n\n")

        # File Contents
        out.write("## Source Code Files\n\n")
        for full_path, rel_path, _, ext in files_to_pack:
            posix_path = rel_path.as_posix()
            anchor = f"file-{posix_path.lower().replace('/', '').replace('.', '').replace(' ', '-').replace('_', '-')}"
            lang = LANG_MAP.get(ext, ext.lstrip('.'))
            if not lang:
                file_name = full_path.name.lower()
                if 'dockerfile' in file_name:
                    lang = 'dockerfile'
                elif 'makefile' in file_name:
                    lang = 'makefile'
                else:
                    lang = 'text'

            out.write(f"<a id=\"{anchor}\"></a>\n")
            out.write(f"### File: `{posix_path}`\n\n")
            
            try:
                with open(full_path, "r", encoding="utf-8", errors="replace") as sf:
                    content = sf.read()
                    line_count = content.count('\n') + 1
                    total_lines += line_count
                    out.write(f"```{lang}\n{content}\n```\n\n")
            except Exception as err:
                out.write(f"```text\n[Error reading file: {err}]\n```\n\n")

    out_size_kb = out_file.stat().st_size / 1024
    est_tokens = int((out_file.stat().st_size / 4))

    print("=" * 60)
    print(f"[OK] Generated AI Markdown: {out_file.name}")
    print(f"[i] Files: {total_files} | Lines of Code: ~{total_lines:,}")
    print(f"[i] Output File Size: {out_size_kb:.2f} KB")
    print(f"[i] Estimated Token Count: ~{est_tokens:,} tokens")
    print("=" * 60)


if __name__ == "__main__":
    main()

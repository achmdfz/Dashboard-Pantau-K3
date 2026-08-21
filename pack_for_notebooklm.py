import os

ignore_dirs = {'.git', 'node_modules', '__pycache__', 'dist', 'build', '.gemini', 'storage_snapshots', 'storage_pelanggaran', 'scratch'}
ignore_exts = {'.png', '.jpg', '.jpeg', '.mp4', '.avi', '.pyc', '.ico', '.svg', '.lock', '.log', '.ttf', '.woff', '.woff2'}

out_file = 'project_codebase_for_notebooklm.md'
with open(out_file, 'w', encoding='utf-8') as out:
    out.write('# PLN APD Monitoring - Complete Codebase & Documentation\n\n')
    for root, dirs, files in os.walk('.'):
        dirs[:] = [d for d in dirs if d not in ignore_dirs]
        for f in sorted(files):
            ext = os.path.splitext(f)[1].lower()
            if ext in ignore_exts or f in ['package-lock.json', out_file, 'pack_for_notebooklm.py']:
                continue
            fpath = os.path.join(root, f)
            relpath = os.path.relpath(fpath, '.')
            try:
                with open(fpath, 'r', encoding='utf-8', errors='ignore') as src:
                    content = src.read()
                lang = ext.lstrip('.')
                out.write(f'## File: {relpath}\n\n```{lang}\n{content}\n```\n\n')
            except Exception as e:
                pass

print(f"DONE: Successfully packaged all files into {out_file} (Size: {os.path.getsize(out_file)/1024:.1f} KB)")

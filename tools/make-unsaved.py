"""Two recovery copies left by windows that have gone, in a test's own folder:
python tools/make-unsaved.py <folder>   (tools/suites.ps1, for controltest13)"""
import json, os, shutil, sys, time, zipfile
out = os.path.join(os.path.abspath(sys.argv[1]), 'recovery')
os.makedirs(out, exist_ok=True)
files = []
# (the first one's file was saved after the copy was made: by somebody else, or on another PC)
shutil.copy('app/fixtures/0.3.47.opub', os.path.join(out, 'Sports day.opub'))
os.utime(os.path.join(out, 'Sports day.opub'))
for n, (name, original, ago) in enumerate([('Sports day.opub', os.path.join(out, 'Sports day.opub'), 3600), ('Publication1', None, 90000)]):
    f = os.path.join(out, f'left-{n}.recovery.opub')
    with zipfile.ZipFile('app/fixtures/0.3.47.opub') as a, zipfile.ZipFile(f, 'w', zipfile.ZIP_DEFLATED) as b:
        for i in a.namelist():
            if i != 'recovery.json':
                b.writestr(i, a.read(i))
        b.writestr('recovery.json', json.dumps({'name': name, 'original': original, 'time': int(time.time()) - ago}))
    files.append(f)
json.dump(files, open(os.path.join(out, 'index.json'), 'w', encoding='utf-8'))

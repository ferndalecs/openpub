"""Makes a .opub that looks as if a later OpenPub had saved it: a higher format number, a later
version, and a field this version doesn't know. tools/oldfilestest.js opens it.
Usage: python tools/make-newer-opub.py app/fixtures/0.3.47.opub out/newer.opub"""
import json, sys, zipfile

src, dest = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(src) as zin, zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        data = zin.read(item.filename)
        if item.filename == "document.json":
            doc = json.loads(data)
            doc["format"] = 99
            doc["something_new"] = {"kept": "by the newer version only"}
            data = json.dumps(doc).encode("utf-8")
        elif item.filename == "openpub-version.txt":
            data = b"OpenPub 9.9.9\n"
        zout.writestr(item.filename, data)

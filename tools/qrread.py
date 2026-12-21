"""Reads the QR code in a picture and checks what it says (tools/suites.ps1 runs it after
tools/qrtest.js):

python tools/qrread.py out/qr-page.png https://www.example.org/openpub-qr

Uses OpenCV's QR reader (pip install opencv-python-headless; Apache-2.0; a test tool only).
Prints OK / FAIL lines and a SUMMARY line; exits 1 if anything failed.
"""
import sys

path, want = sys.argv[1], sys.argv[2]
try:
    import cv2
    img = cv2.imread(path)
    said = cv2.QRCodeDetector().detectAndDecode(img)[0] if img is not None else None
except Exception as e:  # noqa: BLE001
    said = None
    print('FAIL the QR reader could not run -- ' + str(e))
ok = said == want
print(('OK   ' if ok else 'FAIL ') + 'a phone reading the code on the page gets the address' + ('' if ok else f' -- read {said!r}, wanted {want!r}'))
print(f'SUMMARY {int(ok)} OK, {int(not ok)} FAIL')
sys.exit(0 if ok else 1)

"""Reads PDF pages for the test tools, with pypdfium2 (Google's PDFium; Apache-2.0 or
BSD-3-Clause - `pip install pypdfium2`) and Pillow.

    doc = pdfpages.open_pdf(path)        len(doc) pages
    pdfpages.size(doc, i)                page i's (width, height) in points (i from 0)
    pdfpages.picture(doc, i, dpi)        page i as an RGB Pillow image (grey=True: 'L')
    pdfpages.lines(doc, i)               its lines of text: (text, left, top, right, bottom) in
                                         points from the page's top left corner, top to bottom
"""
import pypdfium2 as pdfium


def open_pdf(path):
    return pdfium.PdfDocument(str(path))


def size(doc, i):
    return doc[i].get_size()


def picture(doc, i, dpi, grey=False):
    return doc[i].render(scale=dpi / 72, grayscale=grey).to_pil().convert('L' if grey else 'RGB')


def lines(doc, i):
    page = doc[i]
    height = page.get_height()
    text = page.get_textpage()
    out = []
    for k in range(text.count_rects()):
        left, bottom, right, top = text.get_rect(k)
        words = text.get_text_bounded(left=left, bottom=bottom, right=right, top=top).replace('\r', '').replace('\n', ' ').strip()
        if words:
            out.append((words, left, height - top, right, height - bottom))
    out.sort(key=lambda r: (round(r[2]), r[1]))
    return out

"""Writes doc.docx, beside this script, for the Word view's tests (python-docx 1.2.0). Every word in it is made up.

In order: a header with text and a page number Word last drew as 7; a title, a paragraph in Vietnamese; a list of two
items and a third under another list id of the same definition (Word counts it 3); a web link and a link to "Phần cuối";
a table; a picture with a caption whose number is a simple field; Word's own page mark; a paragraph; a hard page break
with Word's mark after it; "Phần cuối"; and a chart part the library leaves out.

Run: python scripts/cdp/fixtures/docx/make-doc.py
"""

import struct
import zlib
from io import BytesIO
from pathlib import Path

from docx import Document
from docx.enum.text import WD_BREAK
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Cm, Pt


def png(width, height):
    rows = b"".join(b"\0" + bytes((60, 120 + y % 90, 160) * width) for y in range(height))

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    head = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


def soft_break(paragraph):
    """The mark Word leaves where it last started a page by itself."""
    run = OxmlElement("w:r")
    run.append(OxmlElement("w:lastRenderedPageBreak"))
    paragraph._p.insert(1 if paragraph._p.pPr is not None else 0, run)


def link(paragraph, text, **attrs):
    el = OxmlElement("w:hyperlink")
    for name, value in attrs.items():
        el.set(qn("r:id" if name == "rid" else "w:anchor"), value)
    run = OxmlElement("w:r")
    t = OxmlElement("w:t")
    t.text = text
    run.append(t)
    el.append(run)
    paragraph._p.append(el)


def numbered(doc, text, num_id):
    p = doc.add_paragraph(text)
    p._p.get_or_add_pPr().append(
        parse_xml(f'<w:numPr {nsdecls("w")}><w:ilvl w:val="0"/><w:numId w:val="{num_id}"/></w:numPr>')
    )


doc = Document()
section = doc.sections[0]
section.page_width, section.page_height = Cm(21), Cm(29.7)
normal = doc.styles["Normal"]
normal.font.name, normal.font.size = "Times New Roman", Pt(13)

header = section.header.paragraphs[0]
header.add_run("Báo cáo quý I, trang ")
for kind, text in (("begin", None), (None, " PAGE "), ("separate", None), ("text", "7"), ("end", None)):
    run = header.add_run(text if kind == "text" else "")
    if kind is None:
        instr = OxmlElement("w:instrText")
        instr.set(qn("xml:space"), "preserve")
        instr.text = text
        run._r.append(instr)
    elif kind != "text":
        char = OxmlElement("w:fldChar")
        char.set(qn("w:fldCharType"), kind)
        run._r.append(char)
header.add_run(".")

doc.add_heading("Kế hoạch quý I: Nhà máy Lá Xanh", 0)
doc.add_paragraph("Nhà máy trồng thêm ba nghìn cây xanh và thay toàn bộ đèn cũ trước cuối tháng ba.")

numbering = doc.part.numbering_part.element
numbering.insert(
    0,
    parse_xml(
        f'<w:abstractNum {nsdecls("w")} w:abstractNumId="90"><w:lvl w:ilvl="0"><w:start w:val="1"/>'
        '<w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/></w:lvl></w:abstractNum>'
    ),
)
for num_id in (90, 91):
    numbering.append(parse_xml(f'<w:num {nsdecls("w")} w:numId="{num_id}"><w:abstractNumId w:val="90"/></w:num>'))
numbered(doc, "Trồng cây ở cổng chính", 90)
numbered(doc, "Thay đèn ở kho", 90)
numbered(doc, "Báo cáo cho tổ trưởng", 91)

links = doc.add_paragraph("Xem ")
link(links, "trang hướng dẫn", rid=doc.part.relate_to("https://example.com/huong-dan", RT.HYPERLINK, is_external=True))
links.add_run(" hoặc ")
link(links, "đi tới phần cuối", anchor="phan_cuoi")

table = doc.add_table(rows=3, cols=3, style="Table Grid")
for r, row in enumerate((("Tháng", "Số cây", "Số đèn"), ("Một", "900", "40"), ("Hai", "2100", "65"))):
    for c, value in enumerate(row):
        table.cell(r, c).text = value

doc.add_picture(BytesIO(png(240, 90)), width=Cm(9))
caption = doc.add_paragraph("Hình ")
field = OxmlElement("w:fldSimple")
field.set(qn("w:instr"), " SEQ Hình \\* ARABIC ")
run = OxmlElement("w:r")
t = OxmlElement("w:t")
t.text = "1"
run.append(t)
field.append(run)
caption._p.append(field)
caption.add_run(": Khu vườn sau nhà máy")

soft_break(doc.add_paragraph("Trang hai: họp đầu tuần lúc 9 giờ."))
doc.add_paragraph("Mỗi tổ gửi số liệu trước thứ sáu.").add_run().add_break(WD_BREAK.PAGE)

last = doc.add_heading("Phần cuối", 1)
soft_break(last)
for name, extra in (("w:bookmarkStart", {"w:id": "1", "w:name": "phan_cuoi"}), ("w:bookmarkEnd", {"w:id": "1"})):
    mark = OxmlElement(name)
    for key, value in extra.items():
        mark.set(qn(key), value)
    last._p.append(mark)
chart = doc.add_paragraph("Biểu đồ dưới đây chỉ có trong Word.")
chart._p.append(
    parse_xml(
        f'<w:r {nsdecls("w", "wp", "a", "r")}><w:drawing><wp:inline><wp:extent cx="3600000" cy="1800000"/>'
        '<wp:docPr id="9" name="Chart"/><a:graphic><a:graphicData '
        'uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart '
        'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId999"/></a:graphicData></a:graphic>'
        "</wp:inline></w:drawing></w:r>"
    )
)
for _ in range(12):
    doc.add_paragraph("Mọi con số trong tài liệu này đều là ví dụ.")

doc.save(Path(__file__).with_name("doc.docx"))

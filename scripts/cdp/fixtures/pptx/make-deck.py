"""Writes deck.pptx, beside this script, for the .pptx view's tests (python-pptx 1.0.2). Every word in it is made up.

Slides, in order. "missing" marks a slide that must carry the "Something on this slide is missing here" line.

   1  a title and Vietnamese text
   2  a table
   3  a bar chart
   4  SmartArt with its drawing part
   5  SmartArt without its drawing part                              missing
   6  an EMF picture the library cannot read (header and EOF only)   missing
   7  a web link in text, one on a shape, and a link to slide 2
   8  a hidden slide
   9  plain text
  10  an embedded sheet whose preview is that same EMF              missing

Run: python scripts/cdp/fixtures/pptx/make-deck.py
"""

import struct
from pathlib import Path

from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE
from pptx.enum.shapes import MSO_SHAPE
from pptx.opc.constants import RELATIONSHIP_TYPE as RT
from pptx.opc.package import Part
from pptx.opc.packuri import PackURI
from pptx.oxml import parse_xml
from pptx.util import Inches

NS = (
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
)
DGM = "http://schemas.openxmlformats.org/drawingml/2006/diagram"
DSP = "http://schemas.microsoft.com/office/drawing/2008/diagram"
DML_TYPE = "application/vnd.openxmlformats-officedocument.drawingml.diagram"
REL_OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
DRAWING_REL = "http://schemas.microsoft.com/office/2007/relationships/diagramDrawing"
DRAWING_TYPE = "application/vnd.ms-office.drawingml.diagramDrawing+xml"

prs = Presentation()


def titled(title):
    slide = prs.slides.add_slide(prs.slide_layouts[5])  # title only
    slide.shapes.title.text = title
    return slide


def paragraphs(slide, lines, top=2.0):
    frame = slide.shapes.add_textbox(Inches(0.8), Inches(top), Inches(8.4), Inches(3.5)).text_frame
    frame.word_wrap = True
    frame.text = lines[0]
    for line in lines[1:]:
        frame.add_paragraph().text = line
    return frame


def part(slide, name, content_type, xml, rel_type):
    blob = xml.encode("utf-8") if isinstance(xml, str) else xml
    return slide.part.relate_to(Part(PackURI(name), content_type, prs.part.package, blob), rel_type)


def smartart(slide, n, labels, drawn):
    """A process diagram: data, layout, style and colour parts, and, when `drawn`, the drawing part that holds the
    shapes PowerPoint saved for it."""
    points = "".join(
        f'<dgm:pt modelId="{i + 1}"><dgm:prSet/><dgm:spPr/><dgm:t><a:bodyPr/><a:p><a:r><a:t>{label}</a:t></a:r></a:p>'
        f"</dgm:t></dgm:pt>"
        for i, label in enumerate(labels)
    )
    head = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    ns = f'xmlns:dgm="{DGM}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
    rel = lambda kind: f"{REL_OFFICE}/diagram{kind}"
    dm = part(
        slide,
        f"/ppt/diagrams/data{n}.xml",
        f"{DML_TYPE}Data+xml",
        f'{head}<dgm:dataModel {ns}><dgm:ptLst><dgm:pt modelId="0" type="doc"/>{points}</dgm:ptLst><dgm:cxnLst/>'
        f"<dgm:bg/><dgm:whole/></dgm:dataModel>",
        rel("Data"),
    )
    lo = part(
        slide,
        f"/ppt/diagrams/layout{n}.xml",
        f"{DML_TYPE}Layout+xml",
        f'{head}<dgm:layoutDef {ns} uniqueId="urn:microsoft.com/office/officeart/2005/8/layout/process1">'
        f"<dgm:layoutNode/></dgm:layoutDef>",
        rel("Layout"),
    )
    qs = part(
        slide,
        f"/ppt/diagrams/quickStyle{n}.xml",
        f"{DML_TYPE}Style+xml",
        f'{head}<dgm:styleDef {ns} uniqueId="urn:microsoft.com/office/officeart/2005/8/quickstyle/simple1"/>',
        rel("QuickStyle"),
    )
    cs = part(
        slide,
        f"/ppt/diagrams/colors{n}.xml",
        f"{DML_TYPE}Colors+xml",
        f'{head}<dgm:colorsDef {ns} uniqueId="urn:microsoft.com/office/officeart/2005/8/colors/accent1_2"/>',
        rel("Colors"),
    )
    if drawn:
        width, gap = 2400000, 300000
        shapes = "".join(
            f'<dsp:sp modelId="{i + 1}"><dsp:nvSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvSpPr/></dsp:nvSpPr>'
            f'<dsp:spPr><a:xfrm><a:off x="{i * (width + gap)}" y="900000"/><a:ext cx="{width}" cy="1200000"/></a:xfrm>'
            f'<a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="accent1"/></a:solidFill>'
            f'</dsp:spPr><dsp:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:r>'
            f'<a:rPr lang="vi-VN" sz="1800"><a:solidFill><a:schemeClr val="lt1"/></a:solidFill></a:rPr>'
            f"<a:t>{label}</a:t></a:r></a:p></dsp:txBody></dsp:sp>"
            for i, label in enumerate(labels)
        )
        part(
            slide,
            f"/ppt/diagrams/drawing{n}.xml",
            DRAWING_TYPE,
            f'{head}<dsp:drawing xmlns:dsp="{DSP}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
            f'<dsp:spTree><dsp:nvGrpSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvGrpSpPr/></dsp:nvGrpSpPr><dsp:grpSpPr/>'
            f"{shapes}</dsp:spTree></dsp:drawing>",
            DRAWING_REL,
        )
    slide.shapes._spTree.append(
        parse_xml(
            f"<p:graphicFrame {NS}>"
            f'<p:nvGraphicFramePr><p:cNvPr id="{100 + n}" name="Diagram {n}"/><p:cNvGraphicFramePr/><p:nvPr/>'
            f"</p:nvGraphicFramePr>"
            f'<p:xfrm><a:off x="457200" y="1828800"/><a:ext cx="8229600" cy="3000000"/></p:xfrm>'
            f'<a:graphic><a:graphicData uri="{DGM}"><dgm:relIds xmlns:dgm="{DGM}" r:dm="{dm}" r:lo="{lo}" '
            f'r:qs="{qs}" r:cs="{cs}"/></a:graphicData></a:graphic></p:graphicFrame>'
        )
    )


def unreadable_emf():
    """An EMF of a header record and EOF: well formed, with no bitmap or PDF inside for a browser to show."""
    header = struct.pack("<II4i4iIIIIHHIIIiiii", 1, 88, 0, 0, 99, 99, 0, 0, 2646, 2646, 0x464D4520, 0x10000, 108, 2,
                         1, 0, 0, 0, 0, 1920, 1080, 508, 286)
    eof = struct.pack("<IIIII", 14, 20, 0, 16, 20)
    return header + eof


def emf_pic(slide, n):
    """A picture (its XML) of the EMF above, as image<n>.emf."""
    rid = part(slide, f"/ppt/media/image{n}.emf", "image/x-emf", unreadable_emf(), RT.IMAGE)
    return (
        f"<p:pic {NS}>"
        f'<p:nvPicPr><p:cNvPr id="{200 + n}" name="Picture EMF {n}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>'
        f'<p:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>'
        f'<p:spPr><a:xfrm><a:off x="1828800" y="1828800"/><a:ext cx="5486400" cy="3657600"/></a:xfrm>'
        f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'
    )


def embedded_sheet(slide):
    """An embedded object as PowerPoint writes one: the Choice names it for VML, the Fallback holds its preview picture."""
    ole = part(slide, "/ppt/embeddings/oleObject1.bin", "application/vnd.openxmlformats-officedocument.oleObject",
               b"made up", RT.OLE_OBJECT)
    obj = f'<p:oleObj name="Worksheet" r:id="{ole}" imgW="5486400" imgH="3657600" progId="Excel.Sheet.12"><p:embed/>'
    slide.shapes._spTree.append(
        parse_xml(
            f"<p:graphicFrame {NS}>"
            f'<p:nvGraphicFramePr><p:cNvPr id="300" name="Object 1"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>'
            f'<p:xfrm><a:off x="1828800" y="1828800"/><a:ext cx="5486400" cy="3657600"/></p:xfrm>'
            f'<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">'
            f'<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">'
            f'<mc:Choice xmlns:v="urn:schemas-microsoft-com:vml" Requires="v">{obj}</p:oleObj></mc:Choice>'
            f"<mc:Fallback>{obj}{emf_pic(slide, 2)}</p:oleObj></mc:Fallback>"
            f"</mc:AlternateContent></a:graphicData></a:graphic></p:graphicFrame>"
        )
    )


# 1
slide = prs.slides.add_slide(prs.slide_layouts[1])
slide.shapes.title.text = "Kế hoạch quý I: Nhà máy Lá Xanh"
body = slide.placeholders[1].text_frame
body.text = "Doanh thu tăng 12% nhờ dòng sản phẩm mới"
body.add_paragraph().text = "Ưu tiên: đào tạo, bảo trì, giảm phế phẩm"
body.add_paragraph().text = "Những chữ có dấu: ắ ằ ẳ ẵ ặ ớ ờ ở ỡ ợ ự ỹ đ"

# 2
slide = titled("Sản lượng theo xưởng")
table = slide.shapes.add_table(4, 3, Inches(0.8), Inches(2), Inches(8.4), Inches(2.4)).table
rows = [("Xưởng", "Tháng 1", "Tháng 2"), ("Gỗ", "1.200", "1.350"), ("Vải", "980", "1.010"), ("Gốm", "430", "515")]
for r, row in enumerate(rows):
    for c, value in enumerate(row):
        table.cell(r, c).text = value

# 3
slide = titled("Đơn hàng theo quý")
data = CategoryChartData()
data.categories = ["Q1", "Q2", "Q3", "Q4"]
data.add_series("2025", (31, 44, 39, 52))
data.add_series("2026", (38, 49, 57, 63))
chart = slide.shapes.add_chart(
    XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(0.8), Inches(1.8), Inches(8.4), Inches(4.8), data
).chart
chart.has_legend = True

# 4, 5
smartart(titled("Quy trình đóng gói"), 1, ["Kiểm tra", "Đóng gói", "Giao hàng"], drawn=True)
smartart(titled("Quy trình không có bản vẽ"), 2, ["Một", "Hai", "Ba"], drawn=False)

# 6
slide = titled("Ảnh EMF")
slide.shapes._spTree.append(parse_xml(emf_pic(slide, 1)))

# 7
slide = titled("Liên kết")
frame = paragraphs(slide, ["Tài liệu: "], top=1.8)
link = frame.paragraphs[0].add_run()
link.text = "trang hướng dẫn"
link.hyperlink.address = "https://example.com/huong-dan"
button = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.8), Inches(3), Inches(3), Inches(0.8))
button.text = "Mở trang web"
button.click_action.hyperlink.address = "https://example.com/nut"
jump = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.8), Inches(4.4), Inches(3), Inches(0.8))
jump.text = "Sang trang 2"
jump.click_action.target_slide = prs.slides[1]

# 8
slide = titled("Trang ẩn")
paragraphs(slide, ["Trang này không trình chiếu."])
slide._element.set("show", "0")

# 9
paragraphs(titled("Ghi chú"), ["Họp đầu tuần lúc 9 giờ.", "Mang theo số liệu kho."])

# 10
embedded_sheet(titled("Bảng tính nhúng"))

out = Path(__file__).with_name("deck.pptx")
prs.save(out)
print(out, out.stat().st_size, "bytes")

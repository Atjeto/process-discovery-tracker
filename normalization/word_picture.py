"""A part of a picture in a Word file, with a place on it marked (C32).

python-docx places whole pictures. Here the picture is stored whole and only
its part is shown (Word's own crop, so Reset Picture brings the rest back),
and the mark is a rectangle grouped with it, so the two move together. A
program that cannot draw a group (the `mc:Fallback`) shows the cropped
picture without the mark.
"""

from __future__ import annotations

from typing import Any
from xml.sax.saxutils import quoteattr

try:
    from docx.oxml import parse_xml
except ImportError:
    parse_xml = None

_EMU = 914400               # per inch
MARK_COLOR = "E8590C"
_MARK_WIDTH = 28575         # 2.25 pt
_MARK_ROOM = 0.05 * _EMU    # the mark stands clear of the control it marks

_NS = " ".join((
    'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',
    'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"',
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
    'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"',
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',
    'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"',
    'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'))
_GROUP_URI = "http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"
_PICTURE_URI = "http://schemas.openxmlformats.org/drawingml/2006/picture"


def shown_size(size, crop, most_w: float, most_h: float) -> tuple[int, int]:
    """(width, height) in EMU of the part shown, as large as `most_w` by
    `most_h` inches allow."""
    w, h = size[0] * (crop[2] - crop[0]), size[1] * (crop[3] - crop[1])
    k = min(most_w / w, most_h / h) * _EMU
    return round(w * k), round(h * k)


def _pic(rid: str, name: str, shape_id: int, crop, cx: int, cy: int) -> str:
    cut = " ".join(f'{side}="{round(v * 100000)}"' for side, v in
                   zip("ltrb", (crop[0], crop[1], 1 - crop[2], 1 - crop[3])))
    return (f'<pic:pic><pic:nvPicPr><pic:cNvPr id="{shape_id}" name={quoteattr(name)}/><pic:cNvPicPr/></pic:nvPicPr>'
            f'<pic:blipFill><a:blip r:embed="{rid}"/><a:srcRect {cut}/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
            f'<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
            f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>')


def _inline(shape_id: int, name: str, alt: str, cx: int, cy: int, uri: str, inner: str) -> str:
    return (f'<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{cx}" cy="{cy}"/>'
            f'<wp:docPr id="{shape_id}" name={quoteattr(name)} descr={quoteattr(alt)}/><wp:cNvGraphicFramePr/>'
            f'<a:graphic><a:graphicData uri="{uri}">{inner}</a:graphicData></a:graphic></wp:inline></w:drawing>')


def _mark_box(mark, crop, cx: int, cy: int) -> tuple[int, int, int, int]:
    """(x, y, width, height) of the mark in the part shown, kept inside it."""
    kx, ky = cx / (crop[2] - crop[0]), cy / (crop[3] - crop[1])
    edge = _MARK_WIDTH / 2
    left = max(edge, (mark[0] - crop[0]) * kx - _MARK_ROOM)
    top = max(edge, (mark[1] - crop[1]) * ky - _MARK_ROOM)
    right = min(cx - edge, (mark[2] - crop[0]) * kx + _MARK_ROOM)
    bottom = min(cy - edge, (mark[3] - crop[1]) * ky + _MARK_ROOM)
    return round(left), round(top), round(right - left), round(bottom - top)


def add_part(doc, path: str, place: dict[str, Any], alt: str, most_w: float, most_h: float) -> None:
    """Add a paragraph with the part of the picture at `path` that `place`
    names (picture_places: `size`, `crop`, `mark`). Raises what python-docx
    raises for a file it cannot read, before anything is added."""
    crop = place.get("crop") or [0, 0, 1, 1]
    cx, cy = shown_size(place["size"], crop, most_w, most_h)
    rid, image = doc.part.get_or_add_image(path)
    first = doc.part.next_id
    name = image.filename or "screenshot"
    plain = _inline(first, name, alt, cx, cy, _PICTURE_URI, _pic(rid, name, first + 1, crop, cx, cy))
    mark = place.get("mark")
    if mark:
        x, y, w, h = _mark_box(mark, crop, cx, cy)
        shape = (f'<wps:wsp><wps:cNvPr id="{first + 2}" name="Where it was clicked"/><wps:cNvSpPr/>'
                 f'<wps:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{w}" cy="{h}"/></a:xfrm>'
                 f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/>'
                 f'<a:ln w="{_MARK_WIDTH}"><a:solidFill><a:srgbClr val="{MARK_COLOR}"/></a:solidFill></a:ln></wps:spPr>'
                 f'<wps:bodyPr/></wps:wsp>')
        group = (f'<wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/>'
                 f'<a:chOff x="0" y="0"/><a:chExt cx="{cx}" cy="{cy}"/></a:xfrm></wpg:grpSpPr>'
                 f'{_pic(rid, name, first + 1, crop, cx, cy)}{shape}</wpg:wgp>')
        plain = (f'<mc:AlternateContent><mc:Choice Requires="wpg">{_inline(first, name, alt, cx, cy, _GROUP_URI, group)}'
                 f'</mc:Choice><mc:Fallback>{plain}</mc:Fallback></mc:AlternateContent>')
    doc.add_paragraph()._p.append(parse_xml(f"<w:r {_NS}>{plain}</w:r>"))

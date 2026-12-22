"""The PDD as the viewer's Document page shows it: the content pdd_export
writes to Word, as a list of blocks, with the places the analyst writes in
marked (contract C30).

`Page` stands in for the Word document: pdd_export's section writers call it
as they call python-docx (add_heading, add_paragraph) and through their own
helpers (a table, a map, a gap to fill), so the page and the file cannot say
different things. draw_page.py runs it and prints the blocks as JSON.

The blocks, in the order the document prints them; every one may carry
`step`, the step_id of the step it is printed under:

  {"t": "title", "text"}                     the title, a place (key "title")
  {"t": "h", "level", "text"}                a heading, 1 to 3
  {"t": "p", "runs": [{"text", "bold", "italic"}], "style"}
  {"t": "small", "text"}                     a step's context line
  {"t": "field", "key", "text", "gap"}       a document field, a place
  {"t": "desc", "text", "own"}               a step's description, a place;
                                             own: the analyst wrote it
  {"t": "kv", "rows": [[label, value, key or null]]}   a row with a key is a place
  {"t": "table", "header", "rows"}
  {"t": "map", "which", "path", "alt"}       a picture of a map: which file it
                                             is drawn from ("steps", "as_is",
                                             "to_be") and the map in it
  {"t": "img", "src", "alt", "w", "h", "place"}  a screenshot, relative to the
                                             project folder, its size in pixels,
                                             the part of it to show
                                             (picture_places) or null
  {"t": "attachments", "rows": [[label, file]]}
"""

from __future__ import annotations

from typing import Any


class MapPicture:
    """A map's picture before it is drawn: the viewer draws it."""

    def __init__(self, which: str, path=()):
        self.which = which
        self.path = list(path)


class _Run:
    def __init__(self, text: str):
        self.text = str(text)
        self.bold = False
        self.italic = False


class _Paragraph:
    def __init__(self, text: str, style: str | None):
        self.style = style
        self.runs = [_Run(text)] if text else []

    def add_run(self, text: str = "") -> _Run:
        run = _Run(text)
        self.runs.append(run)
        return run


class Page:
    """Collects the document's blocks. `step` is set while a step is written."""

    def __init__(self):
        self._blocks: list[Any] = []
        self.step: str | None = None

    def _add(self, t: str, **values) -> None:
        block = {"t": t, **values}
        if self.step:
            block["step"] = self.step
        self._blocks.append(block)

    # ---- what python-docx has too ----
    def add_heading(self, text: str = "", level: int = 1) -> None:
        self._add("h", level=level, text=text)

    def add_paragraph(self, text: str = "", style: str | None = None) -> _Paragraph:
        p = _Paragraph(text, style)
        self._add("p", paragraph=p)
        return p

    # ---- what pdd_export's helpers write ----
    def title(self, text: str) -> None:
        self._add("title", text=text)

    def small(self, text: str, italic: bool = False) -> None:
        self._add("small", text=text, italic=italic)

    def field(self, key: str, text: str, gap: str) -> None:
        self._add("field", key=key, text=text, gap=gap)

    def description(self, text: str, own: bool) -> None:
        self._add("desc", text=text, own=own)

    def kv(self, rows, places: dict[str, str]) -> None:
        self._add("kv", rows=[[str(k), str(v), places.get(k)] for k, v in rows])

    def table(self, header, rows) -> None:
        self._add("table", header=list(header), rows=[[str(c) for c in r] for r in rows])

    def map(self, picture: MapPicture, alt: str) -> None:
        self._add("map", which=picture.which, path=picture.path, alt=alt)

    def image(self, src: str, alt: str, size, place=None) -> None:
        w, h = size or (None, None)
        self._add("img", src=src, alt=alt, w=w, h=h, place=place)

    def attachments(self, rows) -> None:
        self._add("attachments", rows=[list(r) for r in rows])

    def blocks(self) -> list[dict[str, Any]]:
        """The blocks as JSON values: a paragraph is read now, since its
        writer goes on adding to it after it was started."""
        out = []
        for b in self._blocks:
            b = dict(b)
            p = b.pop("paragraph", None)
            if p is not None:
                b["runs"] = [{"text": r.text, "bold": bool(r.bold), "italic": bool(r.italic)}
                             for r in p.runs]
                b["style"] = p.style
            out.append(b)
        return out

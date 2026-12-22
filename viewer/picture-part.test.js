"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { placeOf, layout, partHtml } = require("./picture-part.js");

const PLACE = { size: [2000, 1000], crop: [0.1, 0.2, 0.6, 0.7], mark: [0.2, 0.6, 0.25, 0.65] };

test("the part fills its box and the picture lies behind it where the part is", () => {
  // 1000 by 500 px in a box 1.6 wide for its height: the whole width.
  const at = layout(PLACE, 1.6);
  assert.deepEqual([at.ratio, at.width], [2, "100%"]);
  assert.deepEqual(at.picture, { left: "-20%", top: "-40%", width: "200%", height: "200%" });
  assert.deepEqual(at.mark, { left: "20%", top: "80%", width: "10%", height: "10%" });
  // A part taller than the box is as high as it.
  assert.equal(layout({ size: [2000, 1000], crop: [0, 0, 0.4, 1] }, 1.6).width, "50%");
});

test("a mark on a picture shown whole keeps the whole picture", () => {
  const at = layout({ size: [1600, 1000], mark: [0.5, 0.5, 0.6, 0.6] }, 1.6);
  assert.deepEqual(at.picture, { left: "0%", top: "0%", width: "100%", height: "100%" });
  assert.equal(at.mark.left, "50%");
});

test("a picture without a place, or with a broken one, is shown as it is", () => {
  for (const p of [null, undefined, {}, { size: [0, 0], crop: PLACE.crop }, { size: [10, 10] }, { size: [10, 10], crop: [1, 1, 0, 0] }, { crop: PLACE.crop }]) {
    assert.equal(placeOf(p), null);
    assert.equal(partHtml(p, "a.png", "A", 1.6), "");
  }
});

test("the HTML carries the alternative text and escapes what it is given", () => {
  const html = partHtml(PLACE, 'a".png', "Step <3>", 1.6);
  assert.ok(html.includes('src="a&quot;.png"') && html.includes("Step &lt;3&gt;") && html.includes('class="pic-mark"'));
});

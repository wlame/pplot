import { expect, test } from "bun:test";
import { escapeXml, SvgText } from "../../src/viewer/svg-text";

test("an SvgText writes its element, attributes and children as markup", () => {
  const root = new SvgText("svg");
  root.setAttribute("width", "10");
  const text = new SvgText("text");
  text.textContent = "a < b";
  root.append(text, new SvgText("line"));
  expect(String(root)).toBe('<svg width="10"><text>a &lt; b</text><line></line></svg>');
  expect(root.getAttribute("width")).toBe("10");
  expect(root.textContent).toBe("a < b");
});

test("text and attribute values from the map can never become markup", () => {
  const node = new SvgText("text");
  node.setAttribute("aria-label", 'x" onload="alert(1)');
  node.textContent = "<script>&</script>";
  expect(String(node)).toBe(
    '<text aria-label="x&quot; onload=&quot;alert(1)">&lt;script&gt;&amp;&lt;/script&gt;</text>',
  );
  expect(escapeXml(`<&">`)).toBe("&lt;&amp;&quot;&gt;");
});

test("setting the text replaces the children, and prepend puts a child first", () => {
  const node = new SvgText("g");
  node.append(new SvgText("rect"));
  node.textContent = "only text";
  expect(String(node)).toBe("<g>only text</g>");
  node.append(new SvgText("b"));
  node.prepend(new SvgText("a"));
  expect(String(node)).toBe("<g><a></a><b></b></g>");
});

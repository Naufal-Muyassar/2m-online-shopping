/**
 * A small, safe subset of Markdown for assistant answers: paragraphs, bullet and numbered lists,
 * and **bold**. It returns plain data, so React escapes every character and no HTML from the
 * model ever reaches the page.
 */
export type Inline = { text: string; bold: boolean };
export type Block =
  | { kind: "p"; parts: Inline[] }
  | { kind: "ul"; items: Inline[][] }
  | { kind: "ol"; items: Inline[][]; start: number };

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBER = /^\s*(\d{1,3})[.)]\s+(.*)$/;

export function parseInline(text: string): Inline[] {
  const parts: Inline[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index), bold: false });
    parts.push({ text: m[1]!, bold: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), bold: false });
  return parts;
}

export function parseRich(text: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];

  const flush = () => {
    if (para.length) blocks.push({ kind: "p", parts: parseInline(para.join("\n")) });
    para = [];
  };

  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const bullet = BULLET.exec(line);
    const number = bullet ? null : NUMBER.exec(line);
    const prev = blocks.at(-1);
    if (bullet) {
      flush();
      const item = parseInline(bullet[1]!);
      if (prev?.kind === "ul" && para.length === 0) prev.items.push(item);
      else blocks.push({ kind: "ul", items: [item] });
    } else if (number) {
      flush();
      const item = parseInline(number[2]!);
      if (prev?.kind === "ol") prev.items.push(item);
      else blocks.push({ kind: "ol", items: [item], start: Number(number[1]) });
    } else if (line.trim() === "") {
      flush();
    } else {
      para.push(line.trim());
    }
  }
  flush();
  return blocks;
}

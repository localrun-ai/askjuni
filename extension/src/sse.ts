/** Incremental parser for server sent events. Feed it text chunks, get complete JSON data payloads back. */
export class SseParser {
  private buf = '';
  push(chunk: string): unknown[] {
    this.buf += chunk.replace(/\r\n/g, '\n');
    const out: unknown[] = [];
    let i: number;
    while ((i = this.buf.indexOf('\n\n')) >= 0) {
      const block = this.buf.slice(0, i);
      this.buf = this.buf.slice(i + 2);
      const data = block
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n');
      if (data) {
        try {
          out.push(JSON.parse(data));
        } catch {
          /* skip a malformed block */
        }
      }
    }
    return out;
  }
}

// Reads chosen text files out of a .zip without loading the whole archive: exports that include
// photos and videos can be very large, and only the chat text is wanted. Uses the directory at the
// end of the file, then inflates just the matching entries. Works in browsers and in Node 18+.

const u16 = (v: DataView, o: number) => v.getUint16(o, true);
const u32 = (v: DataView, o: number) => v.getUint32(o, true);

export async function textFilesInZip(zip: Blob, wanted: (name: string) => boolean): Promise<{ name: string; text: string }[]> {
  const tailSize = Math.min(zip.size, 66_000);
  const tail = new DataView(await zip.slice(zip.size - tailSize).arrayBuffer());
  let end = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error("That .zip file can't be read.");
  const dirSize = u32(tail, end + 12), dirAt = u32(tail, end + 16);
  if (dirAt === 0xffffffff) throw new Error("That .zip is too large to read here. Unzip it and choose the folder instead.");

  const dir = new DataView(await zip.slice(dirAt, dirAt + dirSize).arrayBuffer());
  const out: { name: string; text: string }[] = [];
  let o = 0;
  while (o + 46 <= dir.byteLength && u32(dir, o) === 0x02014b50) {
    const method = u16(dir, o + 10), size = u32(dir, o + 20), nameLen = u16(dir, o + 28), extraLen = u16(dir, o + 30), commentLen = u16(dir, o + 32), at = u32(dir, o + 42);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, o + 46, nameLen));
    o += 46 + nameLen + extraLen + commentLen;
    if (!wanted(name) || name.startsWith("__MACOSX/")) continue;
    const local = new DataView(await zip.slice(at, at + 30).arrayBuffer());
    const start = at + 30 + u16(local, 26) + u16(local, 28);
    const data = zip.slice(start, start + size);
    if (method === 0) out.push({ name, text: await data.text() });
    else if (method === 8) out.push({ name, text: await new Response(data.stream().pipeThrough(new DecompressionStream("deflate-raw"))).text() });
  }
  return out;
}

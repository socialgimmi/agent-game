/** Exported saves are gzipped JSON: a career takes a few MB instead of tens. */

function through(data: Blob, stream: CompressionStream | DecompressionStream): ReadableStream {
  return data.stream().pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array<ArrayBuffer>>);
}

/** Lets the browser download a save. */
export async function downloadSave(name: string, text: string): Promise<void> {
  const plain = new Blob([text], { type: 'application/json' });
  // Old browsers cannot compress: plain JSON is read back as well.
  const zip = typeof CompressionStream !== 'undefined';
  const blob = zip ? await new Response(through(plain, new CompressionStream('gzip'))).blob() : plain;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = saveFileName(name) + (zip ? '.gz' : '');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Text of a save file, compressed or not. */
export async function readSaveFile(file: Blob): Promise<string> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (head[0] !== 0x1f || head[1] !== 0x8b) return file.text();
  return new Response(through(file, new DecompressionStream('gzip'))).text();
}

export function saveFileName(name: string): string {
  const safe = name.normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  return `calcio-agent-${safe || 'salvataggio'}.json`;
}

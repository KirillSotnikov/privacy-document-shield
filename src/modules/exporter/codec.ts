/**
 * zlib (RFC 1950) compression via the browser's built-in Compression Streams.
 * 'deflate' in CompressionStream is zlib-wrapped, which is exactly PDF FlateDecode.
 * `new Response(stream)` only reads an in-memory stream; it makes no request.
 */
async function pipe(bytes: Uint8Array, transform: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(transform);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export const deflate = (bytes: Uint8Array) => pipe(bytes, new CompressionStream('deflate'));
export const inflate = (bytes: Uint8Array) => pipe(bytes, new DecompressionStream('deflate'));

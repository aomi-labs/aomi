import { EdgeError } from "../kernel/errors";

/** The body, refused with 413 past the limit whatever its declared length. */
export async function bounded(request: Request, limit: number): Promise<Blob> {
  if (Number(request.headers.get("content-length")) > limit) throw new EdgeError(413, "too_large");
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let read = await reader?.read(); read && !read.done; read = await reader!.read()) {
    size += read.value.byteLength;
    if (size > limit) {
      await reader!.cancel();
      throw new EdgeError(413, "too_large");
    }
    chunks.push(read.value);
  }
  // Stream chunks own their buffers.
  return new Blob(chunks as Uint8Array<ArrayBuffer>[]);
}

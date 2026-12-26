export interface ZipEntry {
  readonly name: string
  readonly data: Uint8Array
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1
  }
  return value
})

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** Little-endian fields, each given as [size in bytes, value]. */
function record(fields: readonly (readonly [2 | 4, number])[]): Uint8Array {
  const bytes = new Uint8Array(fields.reduce((length, [size]) => length + size, 0))
  const view = new DataView(bytes.buffer)
  let offset = 0
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(offset, value, true)
    else view.setUint32(offset, value, true)
    offset += size
  }
  return bytes
}

/**
 * Builds a zip in the given order without compressing anything. Names must be
 * ASCII, and the result must stay under the 4 GB and 65,535-file limits of
 * the plain format.
 */
export function createStoredZip(
  entries: readonly ZipEntry[],
  modified: Date,
): Uint8Array<ArrayBuffer> {
  const time = (modified.getUTCHours() << 11) | (modified.getUTCMinutes() << 5) | (modified.getUTCSeconds() >> 1)
  const date =
    ((modified.getUTCFullYear() - 1980) << 9) | ((modified.getUTCMonth() + 1) << 5) | modified.getUTCDate()
  const files: Uint8Array[] = []
  const directory: Uint8Array[] = []
  let offset = 0

  for (const { name, data } of entries) {
    const nameBytes = new TextEncoder().encode(name)
    const shared = [
      [2, 20], // version needed to extract
      [2, 0], // flags
      [2, 0], // method: stored
      [2, time],
      [2, date],
      [4, crc32(data)],
      [4, data.length], // compressed size
      [4, data.length],
      [2, nameBytes.length],
      [2, 0], // extra field length
    ] as const
    const localHeader = record([[4, 0x04034b50], ...shared])
    files.push(localHeader, nameBytes, data)
    directory.push(
      record([
        [4, 0x02014b50],
        [2, 20], // version made by
        ...shared,
        [2, 0], // comment length
        [2, 0], // disk number
        [2, 0], // internal attributes
        [4, 0], // external attributes
        [4, offset],
      ]),
      nameBytes,
    )
    offset += localHeader.length + nameBytes.length + data.length
  }

  const directorySize = directory.reduce((size, part) => size + part.length, 0)
  const end = record([
    [4, 0x06054b50],
    [2, 0], // this disk
    [2, 0], // disk with the directory
    [2, entries.length],
    [2, entries.length],
    [4, directorySize],
    [4, offset],
    [2, 0], // comment length
  ])
  const zip = new Uint8Array(offset + directorySize + end.length)
  let position = 0
  for (const part of [...files, ...directory, end]) {
    zip.set(part, position)
    position += part.length
  }
  return zip
}

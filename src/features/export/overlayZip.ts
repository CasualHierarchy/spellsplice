// fflate 0.8.4 emits a local header, one Store payload and a signed
// descriptor per frame, then one final directory buffer. Reject layout
// changes rather than applying this workaround to an unknown ZIP format.
const MAX32 = 0xffffffff;
const DESCRIPTOR = 8;
const UTF8 = 0x800;

export function frameName(index: number) {
    return `frame_${String(index + 1).padStart(6, '0')}.png`;
}

function check(valid: boolean) {
    if (!valid) throw new Error('Invalid streaming overlay ZIP layout');
}

function view(bytes: Uint8Array) {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function read64(data: DataView, pos: number) {
    const value = data.getBigUint64(pos, true);
    check(value <= BigInt(Number.MAX_SAFE_INTEGER));
    return Number(value);
}

function checkName(data: DataView, pos: number, length: number, index: number) {
    const name = frameName(index);
    check(length === name.length);
    for (let i = 0; i < length; i++) {
        check(data.getUint8(pos + i) === name.charCodeAt(i));
    }
}

// Retain only sizes, CRCs and the UTF-8 bit to compare each directory
// record with the corresponding bytes already streamed to disk.
export function createOverlayZipValidator(count: number) {
    const sizes = new Uint32Array(count);
    const crcs = new Uint32Array(count);
    const utf8 = new Uint8Array(count);
    let offset = 0;
    let index = 0;
    let next: 'header' | 'payload' | 'descriptor' = 'header';
    let finished = false;

    return {
        accept(bytes: Uint8Array, final: boolean) {
            check(!finished);
            if (final) {
                check(index === count && next === 'header');
                correctOverlayDirectory(bytes, offset, sizes, crcs, utf8);
                finished = true;
                return;
            }

            check(index < count);
            const data = view(bytes);
            const length = data.byteLength;
            if (next === 'header') {
                check(length >= 30 && data.getUint32(0, true) === 0x04034b50);
                const flags = data.getUint16(6, true);
                check((flags & ~UTF8) === DESCRIPTOR && data.getUint16(8, true) === 0);
                utf8[index] = flags >> 8;
                for (const pos of [14, 18, 22]) check(data.getUint32(pos, true) === 0);
                const nameLength = data.getUint16(26, true);
                check(length === 30 + nameLength && data.getUint16(28, true) === 0);
                checkName(data, 30, nameLength, index);
                next = 'payload';
            } else if (next === 'payload') {
                // A single 1080p PNG always fits a classic descriptor.
                check(length < MAX32);
                sizes[index] = length;
                next = 'descriptor';
            } else {
                check(length === 16 && data.getUint32(0, true) === 0x08074b50);
                check(data.getUint32(8, true) === sizes[index]);
                check(data.getUint32(12, true) === sizes[index]);
                crcs[index++] = data.getUint32(4, true);
                next = 'header';
            }
            offset += length;
            check(Number.isSafeInteger(offset));
        },
        assertFinished() {
            check(finished);
        },
    };
}

function directoryLength(data: DataView, offset: number, count: number) {
    // No archive comment or split disks in the overlay writer.
    const end = data.byteLength - 22;
    check(end >= 0 && data.getUint32(end, true) === 0x06054b50);
    check(data.getUint32(end + 4, true) === 0 && data.getUint16(end + 20, true) === 0);
    const entries = data.getUint16(end + 10, true);
    check(data.getUint16(end + 8, true) === entries);
    const length = data.getUint32(end + 12, true);
    const start = data.getUint32(end + 16, true);
    if (length !== MAX32) {
        check(entries === count && start === offset && length === end);
        return end;
    }

    // fflate replaces all classic fields and emits a 56-byte ZIP64
    // end record followed by a 20-byte locator.
    const zip64 = end - 76;
    const locator = end - 20;
    check(zip64 >= 0 && entries === 0xffff && start === MAX32);
    check(data.getUint32(locator, true) === 0x07064b50);
    check(data.getUint32(locator + 4, true) === 0 && data.getUint32(locator + 16, true) === 1);
    check(read64(data, locator + 8) === offset + zip64);
    check(data.getUint32(zip64, true) === 0x06064b50 && read64(data, zip64 + 4) === 44);
    check(data.getBigUint64(zip64 + 16, true) === 0n);
    check(read64(data, zip64 + 24) === count && read64(data, zip64 + 32) === count);
    check(read64(data, zip64 + 40) === zip64 && read64(data, zip64 + 48) === offset);
    return zip64;
}

export function correctOverlayDirectory(
    bytes: Uint8Array,
    offset: number,
    sizes: Uint32Array,
    crcs: Uint32Array,
    utf8: Uint8Array,
) {
    const data = view(bytes);
    const end = directoryLength(data, offset, sizes.length);
    let pos = 0;
    let local = 0;
    for (let i = 0; i < sizes.length; i++) {
        check(pos + 46 <= end && data.getUint32(pos, true) === 0x02014b50);
        const flags = data.getUint16(pos + 8, true);
        check((flags & ~DESCRIPTOR) === utf8[i] << 8);
        check(data.getUint16(pos + 10, true) === 0);
        check(data.getUint32(pos + 16, true) === crcs[i]);
        const nameLength = data.getUint16(pos + 28, true);
        const extra = data.getUint16(pos + 30, true);
        const comment = data.getUint16(pos + 32, true);
        const fields = pos + 46 + nameLength;
        const next = fields + extra + comment;
        check(next <= end && data.getUint16(pos + 34, true) === 0);
        checkName(data, pos + 46, nameLength, i);

        // For offsets beyond 32 bits fflate stores both sizes and the
        // offset in extra field 1, even for small individual frames.
        const large = local > MAX32;
        check(data.getUint32(pos + 20, true) === (large ? MAX32 : sizes[i]));
        check(data.getUint32(pos + 24, true) === (large ? MAX32 : sizes[i]));
        check(data.getUint32(pos + 42, true) === (large ? MAX32 : local));
        let found = false;
        for (let field = fields; field < fields + extra; ) {
            check(field + 4 <= fields + extra);
            const length = data.getUint16(field + 2, true);
            check(field + 4 + length <= fields + extra);
            if (data.getUint16(field, true) === 1) {
                check(large && !found && length === 24);
                check(read64(data, field + 4) === sizes[i]);
                check(read64(data, field + 12) === sizes[i]);
                check(read64(data, field + 20) === local);
                found = true;
            }
            field += 4 + length;
        }
        check(found === large);
        data.setUint16(pos + 8, flags | DESCRIPTOR, true);
        local += 30 + nameLength + sizes[i] + 16;
        pos = next;
    }
    check(pos === end && local === offset);
}

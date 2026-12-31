import { afterEach, expect, it, vi } from 'vitest';
import { Buffer } from 'node:buffer';
import { crc32, deflateSync } from 'node:zlib';
import { Zip, ZipPassThrough } from 'fflate/browser';
import { correctOverlayDirectory, createOverlayZipValidator } from './overlayZip';
import type { Clip } from '@/types/clip';
import { exportTransparentOverlay, type ExportOptions } from './pipeline';

vi.mock('fflate', () => import('fflate/browser'));
const encode = vi.hoisted(() => vi.fn<() => Promise<Blob>>());
vi.mock('./compose', () => ({
    Compositor: class {
        setLayout = vi.fn();
        updateOverlay = vi.fn();
        dispose = vi.fn();
        getOverlayCanvas = () => ({ convertToBlob: encode });
    },
}));

afterEach(() => {
    vi.restoreAllMocks();
    encode.mockReset();
});

function runExport(frames: number) {
    // Node has no Worker. Feed the native fallback synthetic frame data.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const chunks: Buffer[] = [];
    const sink = {
        write: vi.fn(async (data: Uint8Array) => {
            chunks.push(Buffer.from(data));
        }),
        close: vi.fn(async () => {}),
        abort: vi.fn(async () => {}),
    };
    const messages: string[] = [];
    const controller = new AbortController();
    const done = exportTransparentOverlay(
        [{ time: 0, duration: 1 } as Clip],
        [],
        [],
        ({ message }) => messages.push(message),
        controller.signal,
        {
            fps: frames,
            overlay: { cardDisplay: { left: {}, right: {} } },
        } as ExportOptions,
        sink as unknown as FileSystemWritableFileStream,
    );
    return { chunks, sink, done, messages, controller };
}

it('matches the browser writer local and central descriptor flags', async () => {
    encode.mockResolvedValue(new Blob(['A']));
    const { done, chunks } = runExport(1);
    await done;
    const bytes = Buffer.concat(chunks);
    const central = bytes.readUInt32LE(bytes.length - 6);
    expect(bytes.readUInt32LE(central)).toBe(0x02014b50);
    expect(bytes.readUInt16LE(6) & 8).toBe(8);
    expect(bytes.readUInt16LE(central + 8) & 8).toBe(bytes.readUInt16LE(6) & 8);
});

function png(alpha: number) {
    function chunk(type: string, body: Buffer) {
        const out = Buffer.alloc(12 + body.length);
        out.writeUInt32BE(body.length);
        out.write(type, 4);
        body.copy(out, 8);
        out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4);
        return out;
    }
    return Buffer.concat([
        Buffer.from('89504e470d0a1a0a', 'hex'),
        chunk('IHDR', Buffer.from('00000001000000010806000000', 'hex')),
        chunk('IDAT', deflateSync(Buffer.from([0, 255, 0, 0, alpha]))),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

it.each([30, 60])('preserves %i stored PNG frames and descriptor CRCs', async (count) => {
    const frames = Array.from({ length: count }, (_, i) =>
        png(count === 30 ? 0 : [0, 128, 255][i % 3])
    );
    for (const frame of frames) encode.mockResolvedValueOnce(new Blob([frame]));
    const { done, chunks, sink } = runExport(count);
    await done;
    expect(sink.close).toHaveBeenCalledOnce();
    const bytes = Buffer.concat(chunks);
    const end = bytes.length - 22;
    expect(bytes.readUInt32LE(end)).toBe(0x06054b50);
    expect(bytes.readUInt16LE(end + 10)).toBe(count);
    const directory = bytes.readUInt32LE(end + 16);
    expect(bytes.readUInt32LE(end + 12)).toBe(count * 62);
    expect(directory + count * 62).toBe(end);
    let local = 0;
    frames.forEach((frame, i) => {
        const central = directory + 62 * i;
        const name = 'frame_' + String(i + 1).padStart(6, '0') + '.png';
        expect(bytes.readUInt32LE(central + 42)).toBe(local);
        expect(bytes.toString('ascii', local + 30, local + 46)).toBe(name);
        expect(bytes.toString('ascii', central + 46, central + 62)).toBe(name);
        expect(bytes.readUInt32LE(local + 6)).toBe(8); // flags + Store
        expect(bytes.readUInt32LE(central + 8)).toBe(8);
        const descriptor = local + 46 + frame.length;
        expect(bytes.subarray(local + 46, descriptor)).toEqual(frame);
        expect(bytes.readUInt32LE(descriptor)).toBe(0x08074b50);
        for (const start of [descriptor + 4, central + 16]) {
            expect(bytes.readUInt32LE(start)).toBe(crc32(frame));
            expect(bytes.readUInt32LE(start + 4)).toBe(frame.length);
            expect(bytes.readUInt32LE(start + 8)).toBe(frame.length);
        }
        local = descriptor + 16;
    });
    expect(local).toBe(directory);
});

it('waits for disk before encoding the next frame', async () => {
    encode.mockResolvedValue(new Blob(['A']));
    const { done, sink, chunks } = runExport(2);
    let release!: () => void;
    const wait = new Promise<void>((resolve) => {
        release = resolve;
    });
    sink.write.mockImplementationOnce(async (data) => {
        chunks.push(Buffer.from(data));
        await wait;
    });
    await vi.waitFor(() => expect(sink.write).toHaveBeenCalledOnce());
    expect(encode).toHaveBeenCalledOnce();
    expect(sink.close).not.toHaveBeenCalled();
    release();
    await done;
    expect(chunks.map(c => c.length)).toEqual([46, 1, 16, 46, 1, 16, 146]);
});

const failures = ['frame', 'directory', 'validation', 'close', 'cancel'];
it.each(failures)('aborts on %s failure without reporting success', async (stage) => {
    encode.mockResolvedValue(new Blob(['A']));
    if (stage === 'validation') {
        const end = Zip.prototype.end;
        vi.spyOn(Zip.prototype, 'end').mockImplementation(function (this: Zip) {
            const send = this.ondata;
            this.ondata = (err, data, final) => {
                if (final) data[0] = 0;
                send(err, data, final);
            };
            end.call(this);
        });
    }
    const { done, sink, messages, controller } = runExport(1);
    if (stage === 'close') sink.close.mockRejectedValueOnce(new Error('close'));
    sink.write.mockImplementation(async (data) => {
        if (stage === 'cancel') controller.abort();
        if (stage === 'frame' || (stage === 'directory' && data.length > 46)) {
            throw new Error(stage);
        }
    });
    const error = stage === 'validation' ? /ZIP/ : stage === 'cancel' ? /Aborted/ : stage;
    await expect(done).rejects.toThrow(error);
    if (stage === 'validation') expect(sink.write).toHaveBeenCalledTimes(3);
    expect(sink.abort).toHaveBeenCalledOnce();
    if (stage !== 'close') expect(sink.close).not.toHaveBeenCalled();
    expect(messages.some(m => m.startsWith('Finished'))).toBe(false);
});

// Use the real browser writer, retaining only the directory for large counts.
function stream(count: number, mutate?: (chunk: Buffer, index: number) => void) {
    const validator = createOverlayZipValidator(count);
    let sequence = 0;
    let result = Buffer.alloc(0);
    const zip = new Zip((err, data, final) => {
        if (err) throw err;
        const chunk = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
        mutate?.(chunk, sequence++);
        validator.accept(chunk, final);
        if (final) result = chunk;
    });
    for (let i = 1; i <= count; i++) {
        const entry = new ZipPassThrough('frame_' + String(i).padStart(6, '0') + '.png');
        zip.add(entry);
        entry.push(new Uint8Array(0), true);
    }
    zip.end();
    validator.assertFinished();
    return result;
}

it('changes exactly 30 bytes in a defective fixture and preserves timestamps and UTF-8', () => {
    const expected = Buffer.alloc(30 * 62 + 22);
    const result = stream(30, (chunk, i) => {
        if (i < 90 && i % 3 === 0) chunk[7] = 8;
        if (i !== 90) return;
        for (let pos = 0; pos < 30 * 62; pos += 62) {
            chunk.writeUInt16LE(0x800, pos + 8);
            chunk.writeUInt16LE(1234, pos + 12);
        }
        chunk.copy(expected);
    });
    const changed = [];
    for (let i = 0; i < result.length; i++) if (expected[i] !== result[i]) changed.push(i);
    expect(changed).toEqual(Array.from({ length: 30 }, (_, i) => 62 * i + 8));
    const before = Buffer.from(result);
    const zeros = new Uint32Array(30);
    correctOverlayDirectory(result, 30 * 62, zeros, zeros, new Uint8Array(30).fill(8));
    expect(result).toEqual(before);
});

it.each([
    [0, 6], [0, 8], [0, 14], [0, 30], [2, 0], [2, 4], [2, 8],
    [3, 0], [3, 8], [3, 10], [3, 16], [3, 20], [3, 28], [3, 30],
    [3, 32], [3, 42], [3, 46], [3, 62], [3, 72], [3, 74], [3, 78],
])('rejects corrupt chunk %i at byte %i', (which, offset) => {
    expect(() => stream(1, (chunk, i) => {
        if (i === which) chunk[offset] ^= 1;
    })).toThrow(/ZIP/);
});

it.each([65534, 65535, 65536])('validates browser writer count %i', (count) => {
    const data = stream(count);
    const end = count * 62;
    expect(data.length).toBe(end + (count > 65535 ? 98 : 22));
    if (count > 65535) {
        expect(data.readUInt32LE(end)).toBe(0x06064b50);
        expect(data.readBigUInt64LE(end + 32)).toBe(BigInt(count));
        expect(data.readBigUInt64LE(end + 48)).toBe(BigInt(end));
        expect(data.readBigUInt64LE(end + 64)).toBe(BigInt(end * 2));
    }
    expect(data.readUInt16LE(data.length - 12)).toBe(Math.min(count, 65535));
    for (let pos = 0; pos < end; pos += 62) {
        if (data.readUInt16LE(pos + 8) !== 8 || data.readUInt32LE(pos + 42) !== pos) {
            throw new Error('Unexpected record at ' + pos);
        }
    }
}, 30000);

// Simulate three large preceding payloads and one small frame. Only
// metadata exists here. The fourth local header starts at target.
function largeDirectory(target: number) {
    const max = 0xffffffff;
    const large = target > max;
    // Keep the third header below the 32-bit sentinel even at 8 GiB.
    const part = Math.min(Math.floor((target - 186) / 3), 2 ** 31 - 63);
    const sizes = Uint32Array.of(part, part, target - 2 * part - 186, 3);
    const offset = target + 65;
    const end = 4 * 62 + (large ? 28 : 0);
    const bytes = Buffer.alloc(end + 98);
    let local = 0;
    for (let i = 0; i < sizes.length; i++) {
        const pos = i * 62;
        const extended = i === 3 && large;
        bytes.writeUInt32LE(0x02014b50, pos);
        bytes.writeUInt32LE(extended ? max : sizes[i], pos + 20);
        bytes.writeUInt32LE(extended ? max : sizes[i], pos + 24);
        bytes.writeUInt16LE(16, pos + 28);
        bytes.writeUInt32LE(extended ? max : local, pos + 42);
        bytes.write('frame_00000' + (i + 1) + '.png', pos + 46);
        if (extended) {
            bytes.writeUInt16LE(28, pos + 30);
            bytes.writeUInt16LE(1, pos + 62);
            bytes.writeUInt16LE(24, pos + 64);
            bytes.writeBigUInt64LE(3n, pos + 66);
            bytes.writeBigUInt64LE(3n, pos + 74);
            bytes.writeBigUInt64LE(BigInt(target), pos + 82);
        }
        local += 62 + sizes[i];
    }
    bytes.writeUInt32LE(0x06064b50, end);
    bytes.writeBigUInt64LE(44n, end + 4);
    bytes.writeBigUInt64LE(4n, end + 24);
    bytes.writeBigUInt64LE(4n, end + 32);
    bytes.writeBigUInt64LE(BigInt(end), end + 40);
    bytes.writeBigUInt64LE(BigInt(offset), end + 48);
    bytes.writeUInt32LE(0x07064b50, end + 56);
    bytes.writeBigUInt64LE(BigInt(offset + end), end + 64);
    bytes.writeUInt32LE(1, end + 72);
    bytes.writeUInt32LE(0x06054b50, end + 76);
    bytes.fill(255, end + 84, end + 96);
    return {
        bytes,
        end,
        correct: () =>
            correctOverlayDirectory(bytes, offset, sizes, new Uint32Array(4), new Uint8Array(4)),
    };
}

const offsets = [0xfffffffe, 0xffffffff, 0x100000000, 0x100000001, 0x200000000];
it.each(offsets)('preserves synthetic local offset %i', (offset) => {
    const { bytes, correct } = largeDirectory(offset);
    const expected = Buffer.from(bytes);
    for (let i = 0; i < 4; i++) expected[62 * i + 8] = 8;
    correct();
    expect(bytes).toEqual(expected);
});

const corruptFields = [-26, -24, -20, -12, -4, 0, 4, 24, 32, 40, 48, 56, 64, 72];
it.each(corruptFields)('rejects corrupted ZIP64 field at relative byte %i', (delta) => {
    const { bytes, end, correct } = largeDirectory(0x100000000);
    bytes[end + delta] ^= 1;
    expect(correct).toThrow(/ZIP/);
});

it('rejects unsafe ZIP64 offsets and truncated final buffers', () => {
    const { bytes, end, correct } = largeDirectory(0x100000000);
    bytes.writeBigUInt64LE(2n ** 53n, end + 48);
    expect(correct).toThrow(/ZIP/);
    const validator = createOverlayZipValidator(0);
    expect(() => validator.accept(bytes.subarray(0, 20), true)).toThrow(/ZIP/);
    expect(() => validator.assertFinished()).toThrow(/ZIP/);
});

it('preserves variable comments and unrelated extra fields', () => {
    const plain = stream(2);
    const first = Buffer.from(plain.subarray(0, 62));
    first.writeUInt16LE(5, 30);
    first.writeUInt16LE(3, 32);
    first[8] = 0;
    const data = Buffer.concat([first, Buffer.from('feca0100ff616263', 'hex'), plain.subarray(62)]);
    data.writeUInt32LE(132, data.length - 10);
    const expected = Buffer.from(data);
    expected[8] = 8;
    const zero = new Uint32Array(2);
    correctOverlayDirectory(data, 124, zero, zero, new Uint8Array(2));
    expect(data).toEqual(expected);
});

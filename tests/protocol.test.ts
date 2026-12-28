import assert from "node:assert/strict";
import { md5Hex, fnv1a32 } from "../src/protocol/codec";
import { buildRequest, Cmd, FrameReader, RESP_HEADER_LEN, NOTIF_HEADER_LEN } from "../src/protocol/frames";
import { notifFrame, respFrame } from "./mockPen";
import vectors from "./vectors.json";

// 1. Request bytes match the Python reference implementation exactly.
for (const vec of vectors as Array<{
	name: string;
	cmd: number;
	serial: number;
	data: string;
	uid: number;
	ts: number;
	hex: string;
	fnv: number;
}>) {
	const raw = buildRequest(vec.cmd, vec.serial, Buffer.from(vec.data, "utf8"), vec.uid, vec.ts);
	assert.equal(raw.toString("hex"), vec.hex, `request bytes for ${vec.name}`);
	assert.equal(fnv1a32(raw.subarray(0x10, 0x24)), vec.fnv, `fnv checksum for ${vec.name}`);
}

// 2. Empty payload becomes a single 0x00 byte (length 45 total).
const emptyRaw = buildRequest(Cmd.NONE, 5, Buffer.alloc(0), 1, 1798359905001);
assert.equal(emptyRaw.length, 45);
assert.equal(emptyRaw[44], 0x00);

// 3. md5 helper matches known values.
assert.equal(md5Hex("你好，扫译笔"), "a211a8fd3f108d701097664033b47502");

// 4. FrameReader reassembles frames fed one byte at a time, including
//    concatenated response + notification + download chunk + notification + heartbeat ack.
const excerptJson = Buffer.from('[{"type":0,"count":1,"total_size":87}]', "utf8");
const chunk = Buffer.concat([Buffer.from([0xff, 0xf3, 0x88, 0xc4]), Buffer.alloc(60, 7)]);
const frames = [
	{ kind: "resp", status: 0, dataType: 1, serial: 2, data: excerptJson },
	{ kind: "notif", code: 50, flag: 0, id: 0, data: Buffer.alloc(0) },
	{ kind: "notif", code: 51, flag: 0, id: 0, data: Buffer.from("Yes, it's indulgent", "utf8") },
	{ kind: "resp", status: 0, dataType: 2, serial: 4, data: chunk },
	{ kind: "notif", code: 52, flag: 1, id: 7, data: Buffer.alloc(0) },
	{ kind: "resp", status: 0, dataType: 0, serial: 187, data: Buffer.from([0x00]) },
] as const;
const stream = Buffer.concat([
	respFrame(0, 1, 2, excerptJson),
	notifFrame(50),
	notifFrame(51, Buffer.from("Yes, it's indulgent", "utf8")),
	respFrame(0, 2, 4, chunk),
	notifFrame(52, Buffer.alloc(0), 1, 7),
	respFrame(0, 0, 187, Buffer.from([0x00])),
]);

const reader = new FrameReader();
const parsed: Array<Record<string, unknown>> = [];
for (const byte of stream) {
	reader.feed(Buffer.from([byte]));
	for (;;) {
		const frame = reader.nextFrame();
		if (!frame) break;
		parsed.push(frame as unknown as Record<string, unknown>);
	}
}
assert.equal(parsed.length, frames.length, "frame count");
for (let i = 0; i < frames.length; i++) {
	const expected = frames[i] as Record<string, unknown>;
	const actual = parsed[i];
	assert.equal(actual.kind, expected.kind, `frame ${i} kind`);
	if (expected.kind === "resp") {
		assert.equal(actual.status, expected.status);
		assert.equal(actual.dataType, expected.dataType);
		assert.equal(actual.serial, expected.serial);
		assert.deepEqual(actual.data, expected.data);
	} else {
		assert.equal(actual.code, expected.code);
		assert.equal(actual.flag, expected.flag);
		assert.equal(actual.id, expected.id);
		assert.deepEqual(actual.data, expected.data);
	}
}
assert.equal(reader.pendingBytes, 0, "no leftover bytes");

// 5. Unknown leading byte is skipped as an unknown frame, next frame still parses.
const mixed = new FrameReader();
mixed.feed(Buffer.concat([Buffer.from([0x12]), respFrame(0, 0, 187, Buffer.from([0x00]))]));
const first = mixed.nextFrame();
assert.equal(first?.kind, "unknown");
const second = mixed.nextFrame();
assert.equal(second?.kind, "resp");
assert.equal(RESP_HEADER_LEN + 1, 13);
assert.equal(NOTIF_HEADER_LEN, 36);

process.stdout.write("PASS protocol.test\n");

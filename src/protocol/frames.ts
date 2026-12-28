import { AUTH_KEY, fnv1a32, hmacMd5 } from "./codec";
import { createHmac } from "node:crypto";

export const PROTOCOL_VERSION = 1;
export const DEFAULT_PORT = 12345;
/** Serial 187 is reserved for the handshake / heartbeat (cmd 0). */
export const HEARTBEAT_SERIAL = 187;

export const Cmd = {
	NONE: 0,
	CHECK_SYNC: 1,
	SYNC_EXCERPT: 2,
	SYNC_VOCABULARY: 3,
	SYNC_RECORDINGS: 4,
	GET_DEVICE_INFO: 13,
	UNBIND_PEN: 14,
	SYNC_COMPLETE: 15,
	DOWNLOAD: 16,
	STOP_REAL_TIME_NOTE: 66,
} as const;

export const NotifCode = {
	SYNC: 0,
	REALTIME_START: 50,
	REALTIME_CONTENT: 51,
	REALTIME_STOP: 52,
} as const;

export interface RespFrame {
	kind: "resp";
	status: number;
	dataType: number;
	serial: number;
	data: Buffer;
}

export interface NotifFrame {
	kind: "notif";
	code: number;
	flag: number;
	id: number;
	data: Buffer;
}

export interface UnknownFrame {
	kind: "unknown";
	head: number;
}

export type PenFrame = RespFrame | NotifFrame | UnknownFrame;

export const RESP_HEADER_LEN = 12;
export const NOTIF_HEADER_LEN = 36;
export const REQUEST_HEADER_LEN = 44;

/**
 * Build a request frame (big-endian). An empty payload becomes a single 0x00
 * byte, matching the native library the official app ships.
 */
export function buildRequest(
	cmd: number,
	serial: number,
	data: Buffer | Uint8Array | string = Buffer.alloc(0),
	uid = 1,
	timestamp: number = Date.now(),
): Buffer {
	let payload: Buffer;
	if (typeof data === "string") payload = Buffer.from(data, "utf8");
	else payload = Buffer.from(data);
	if (payload.length === 0) payload = Buffer.from([0x00]);

	const frame = Buffer.alloc(REQUEST_HEADER_LEN);
	hmacMd5(uid, timestamp).copy(frame, 0x00);
	frame.writeUInt8(PROTOCOL_VERSION, 0x10);
	frame.writeUInt8(cmd & 0xff, 0x11);
	frame.writeUInt16BE(0, 0x12);
	frame.writeUInt32BE(serial >>> 0, 0x14);
	frame.writeUInt32BE(uid >>> 0, 0x18);
	frame.writeBigUInt64BE(BigInt(Math.trunc(timestamp)), 0x1c);
	frame.writeUInt32BE(fnv1a32(frame.subarray(0x10, 0x24)), 0x24);
	frame.writeUInt32BE(payload.length, 0x28);
	return Buffer.concat([frame, payload]);
}

/** Incremental frame parser: bytes may arrive split at arbitrary boundaries. */
export class FrameReader {
	private buf: Buffer = Buffer.alloc(0);

	feed(chunk: Buffer): void {
		this.buf = this.buf.length === 0 ? Buffer.from(chunk) : Buffer.concat([this.buf, chunk]);
	}

	get pendingBytes(): number {
		return this.buf.length;
	}

	nextFrame(): PenFrame | null {
		if (this.buf.length === 0) return null;
		const head = this.buf[0];

		if (head === 0xaa) {
			if (this.buf.length < RESP_HEADER_LEN) return null;
			const status = this.buf[1];
			const dataType = this.buf[2];
			const serial = this.buf.readUInt32BE(4);
			const dataLen = this.buf.readUInt32BE(8);
			const total = RESP_HEADER_LEN + dataLen;
			if (this.buf.length < total) return null;
			const data = Buffer.from(this.buf.subarray(RESP_HEADER_LEN, total));
			this.buf = this.buf.subarray(total);
			return { kind: "resp", status, dataType, serial, data };
		}

		if (head === 0xff) {
			if (this.buf.length < NOTIF_HEADER_LEN) return null;
			const code = this.buf[1];
			const flag = this.buf[2];
			const id = this.buf.readUInt32BE(0x1c);
			const dataLen = this.buf.readUInt32BE(0x20);
			const total = NOTIF_HEADER_LEN + dataLen;
			if (this.buf.length < total) return null;
			const data = Buffer.from(this.buf.subarray(NOTIF_HEADER_LEN, total));
			this.buf = this.buf.subarray(total);
			return { kind: "notif", code, flag, id, data };
		}

		this.buf = this.buf.subarray(1);
		return { kind: "unknown", head };
	}
}

/** Kept for callers that want to verify a request signature independently. */
export function verifyRequest(frame: Buffer): boolean {
	if (frame.length < REQUEST_HEADER_LEN) return false;
	const ts = Number(frame.readBigUInt64BE(0x1c));
	const uid = frame.readUInt32BE(0x18);
	const expected = createHmac("md5", AUTH_KEY)
		.update(`WKpLCoJusoJqDwMu${uid}${ts}`, "utf8")
		.digest();
	return expected.equals(frame.subarray(0, 16));
}

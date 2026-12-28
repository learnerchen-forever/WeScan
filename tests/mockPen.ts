import * as net from "node:net";
import { RESP_HEADER_LEN, NOTIF_HEADER_LEN } from "../src/protocol/frames";

export interface MockData {
	info: Record<string, unknown>;
	excerpts: Array<Record<string, unknown>>;
	vocabulary: Array<Record<string, unknown>>;
	recordings: Array<Record<string, unknown>>;
	recordingBytes: Buffer;
}

export interface ParsedRequest {
	cmd: number;
	serial: number;
	uid: number;
	data: Buffer;
}

export function respFrame(status: number, dataType: number, serial: number, data: Buffer = Buffer.alloc(0)): Buffer {
	const head = Buffer.alloc(RESP_HEADER_LEN);
	head.writeUInt8(0xaa, 0);
	head.writeUInt8(status, 1);
	head.writeUInt8(dataType, 2);
	head.writeUInt32BE(serial, 4);
	head.writeUInt32BE(data.length, 8);
	return Buffer.concat([head, data]);
}

export function notifFrame(code: number, data: Buffer = Buffer.alloc(0), flag = 0, id = 0): Buffer {
	const head = Buffer.alloc(NOTIF_HEADER_LEN);
	head.writeUInt8(0xff, 0);
	head.writeUInt8(code, 1);
	head.writeUInt8(flag, 2);
	head.writeUInt32BE(id, 0x1c);
	head.writeUInt32BE(data.length, 0x20);
	return Buffer.concat([head, data]);
}

/** Parse one request frame out of a buffer; returns null when incomplete. */
export function parseRequest(buf: Buffer): { request: ParsedRequest; consumed: number } | null {
	if (buf.length < 44) return null;
	const dataLen = buf.readUInt32BE(0x28);
	const total = 44 + dataLen;
	if (buf.length < total) return null;
	return {
		request: {
			cmd: buf.readUInt8(0x11),
			serial: buf.readUInt32BE(0x14),
			uid: buf.readUInt32BE(0x18),
			data: Buffer.from(buf.subarray(44, total)),
		},
		consumed: total,
	};
}

/**
 * Minimal fake pen for client tests: handshake, info, sync lists, download
 * with EOF, SYNC_COMPLETE deletion, heartbeat acks and pushed notifications.
 */
export class MockPenServer {
	port = 0;
	data: MockData;
	readonly deleted: Array<{ id: string; type: number }> = [];
	readonly syncCompletePayloads: string[] = [];
	readonly downloads: string[] = [];
	readonly sockets = new Set<net.Socket>();
	/** When true, accept cmd 15 but ignore delete:true (simulates a pen that did not apply it). */
	ignoreDeletes = false;
	private server: net.Server | null = null;

	constructor(data: Partial<MockData> = {}) {
		this.data = {
			info: {
				sn: "YX0000000000000001",
				device_model: "YX-C02",
				firmware_version: "YX2.0.44",
				certification: "MOCK",
				bluetooth_mac_address: "地址: 00:11:22:3:4:5",
			},
			excerpts: [],
			vocabulary: [],
			recordings: [],
			recordingBytes: Buffer.from("ID3-mock-recording-bytes"),
			...data,
		};
	}

	async start(port = 0): Promise<void> {
		this.server = net.createServer((socket) => this.onConnection(socket));
		await new Promise<void>((resolve) => this.server!.listen(port, "127.0.0.1", resolve));
		const addr = this.server.address();
		if (!addr || typeof addr === "string") throw new Error("mock listen failed");
		this.port = addr.port;
	}

	async stop(): Promise<void> {
		for (const s of this.sockets) s.destroy();
		this.sockets.clear();
		if (this.server) await new Promise<void>((resolve) => this.server!.close(() => resolve()));
		this.server = null;
	}

	pushNotif(code: number, data: Buffer = Buffer.alloc(0), flag = 0): void {
		const frame = notifFrame(code, data, flag);
		for (const s of this.sockets) s.write(frame);
	}

	private onConnection(socket: net.Socket): void {
		this.sockets.add(socket);
		let buffer = Buffer.alloc(0);
		socket.on("close", () => this.sockets.delete(socket));
		socket.on("error", () => undefined);
		socket.on("data", (chunk: Buffer) => {
			buffer = Buffer.concat([buffer, chunk]);
			for (;;) {
				const parsed = parseRequest(buffer);
				if (!parsed) break;
				buffer = buffer.subarray(parsed.consumed);
				this.handle(socket, parsed.request);
			}
		});
	}

	private active(collection: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
		return collection.filter((it) => !this.deleted.some((d) => d.id === it.id));
	}

	private states(): Array<{ type: number; count: number; total_size: number }> {
		const make = (type: number, items: Array<Record<string, unknown>>, sizeOf: (it: Record<string, unknown>) => number) => ({
			type,
			count: items.length,
			total_size: items.reduce((sum, it) => sum + sizeOf(it), 0),
		});
		const excerpts = this.active(this.data.excerpts);
		const vocabulary = this.active(this.data.vocabulary);
		const recordings = this.active(this.data.recordings);
		return [
			make(0, excerpts, (it) => Number(it.size ?? Buffer.byteLength(typeof it.content === "string" ? it.content : "", "utf8"))),
			make(1, vocabulary, () => 0),
			make(2, recordings, (it) => Number(it.size ?? 0)),
		];
	}

	private handle(socket: net.Socket, req: ParsedRequest): void {
		switch (req.cmd) {
			case 0: // handshake + heartbeat
				socket.write(respFrame(0, 0, 187, Buffer.from([0x00])));
				return;
			case 13:
				socket.write(respFrame(0, 1, req.serial, Buffer.from(JSON.stringify(this.data.info), "utf8")));
				return;
			case 1:
				socket.write(respFrame(0, 1, req.serial, Buffer.from(JSON.stringify(this.states()), "utf8")));
				return;
			case 2:
			case 3:
			case 4: {
				const source = req.cmd === 2 ? this.data.excerpts : req.cmd === 3 ? this.data.vocabulary : this.data.recordings;
				socket.write(respFrame(0, 1, req.serial, Buffer.from(JSON.stringify(this.active(source)), "utf8")));
				return;
			}
			case 15: {
				const text = req.data.toString("utf8");
				this.syncCompletePayloads.push(text);
				try {
					const items = JSON.parse(text) as Array<{ id: string; type: number; delete?: boolean }>;
					for (const it of items) {
						if (it.delete && !this.ignoreDeletes) this.deleted.push({ id: it.id, type: it.type });
					}
				} catch {
					// ignore malformed payloads like the real pen would
				}
				return; // the pen never answers cmd 15
			}
			case 16: {
				let id = "";
				try {
					id = (JSON.parse(req.data.toString("utf8")) as { id: string }).id;
				} catch {
					id = req.data.toString("utf8");
				}
				this.downloads.push(id);
				const bytes = this.data.recordingBytes;
				const chunkSize = Math.max(1, Math.ceil(bytes.length / 3));
				for (let offset = 0; offset < bytes.length; offset += chunkSize) {
					const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize));
					socket.write(respFrame(0, 2, req.serial, chunk));
				}
				// Real pen: closes the connection after the last chunk.
				socket.end();
				return;
			}
			default:
				// unknown commands: no reply (like the firmware)
				return;
		}
	}
}

import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as net from "node:net";
import * as path from "node:path";
import {
	buildRequest,
	Cmd,
	DEFAULT_PORT,
	FrameReader,
	HEARTBEAT_SERIAL,
	PenFrame,
	RespFrame,
} from "../protocol/frames";
import type {
	ExcerptItem,
	PenDeviceInfo,
	RecordingItem,
	SyncState,
	VocabularyItem,
} from "../types";

interface PendingRequest {
	resolve: (frame: RespFrame) => void;
	reject: (err: Error) => void;
	timer: number;
}

interface ActiveDownload {
	serial: number;
	expectedSize?: number;
	filePath: string;
	stream: fs.WriteStream;
	hash: ReturnType<typeof createHash>;
	received: number;
	idleTimer: number | null;
	settled: boolean;
	streamError: Error | null;
	resolve: (res: { bytes: number; md5: string }) => void;
	reject: (err: Error) => void;
}

export interface DownloadResult {
	bytes: number;
	md5: string;
}

export interface PenDeleteItem {
	id: string;
	type: number;
}

export interface DeleteItemsOptions {
	/** Items sent per SYNC_COMPLETE frame (default 25). */
	chunkSize?: number;
	/** Quiet wait after each fire-and-forget frame (default 80 ms). */
	settleMs?: number;
	/** How long to poll CHECK_SYNC for confirmation (default 8000 ms). */
	verifyTimeoutMs?: number;
	/** Delay between confirmation polls (default 350 ms). */
	pollMs?: number;
}

/** Thrown when the pen keeps listing items after a delete was sent. */
export class DeleteNotConfirmedError extends Error {
	constructor(
		readonly remaining: number,
		readonly seconds: number,
		message?: string,
	) {
		super(message ?? `扫译笔未确认删除：等待 ${seconds} 秒后仍有 ${remaining} 条在队列中`);
		this.name = "DeleteNotConfirmedError";
	}
}

/**
 * TCP client for the EverSCAN pen (port 12345). Wire format and command
 * semantics: see everscan_protocol.md.
 *
 * Events:
 *   "notification" (frame: NotifFrame)  real-time note frames (code 50/51/52)
 *   "closed"                            socket went away (peer closed or error)
 *   "heartbeatTimeout"                  two heartbeat intervals without an ack
 */
export class PenClient extends EventEmitter {
	readonly host: string;
	readonly port: number;
	uid: number;
	connectionTimeoutMs = 6000;

	private socket: net.Socket | null = null;
	private reader = new FrameReader();
	private connected = false;
	private pending = new Map<number, PendingRequest>();
	private serial = 0;
	private activeDownload: ActiveDownload | null = null;
	private hbTimer: number | null = null;
	private hbAwaiting = false;
	private hbMissed = 0;
	private lastSocketError: Error | null = null;

	constructor(host: string, port = DEFAULT_PORT, uid = 1) {
		super();
		this.host = host;
		this.port = port;
		this.uid = uid;
	}

	get isConnected(): boolean {
		return this.connected && this.socket !== null;
	}

	get addressLabel(): string {
		return `${this.host}:${this.port}`;
	}

	// -- connection ---------------------------------------------------------

	async connect(timeoutMs = this.connectionTimeoutMs): Promise<void> {
		this.destroySocket();
		const socket = net.createConnection({ host: this.host, port: this.port });
		socket.setNoDelay(true);
		this.reader = new FrameReader();
		this.lastSocketError = null;

		await new Promise<void>((resolve, reject) => {
			let settled = false;
			const timer = window.setTimeout(() => {
				if (settled) return;
				settled = true;
				socket.destroy();
				reject(new Error(`连接 ${this.addressLabel} 超时`));
			}, timeoutMs);
			socket.once("connect", () => {
				if (settled) return;
				settled = true;
				window.clearTimeout(timer);
				resolve();
			});
			socket.once("error", (err) => {
				if (settled) return;
				settled = true;
				window.clearTimeout(timer);
				reject(new Error(`无法连接 ${this.addressLabel}：${err.message}`));
			});
		});

		this.socket = socket;
		this.connected = true;
		socket.on("data", (chunk: Buffer) => this.onData(chunk));
		socket.on("error", (err: Error) => {
			this.lastSocketError = err;
		});
		socket.on("close", () => this.onSocketClose(socket));

		// Handshake: cmd NONE, serial 187, one zero byte; the reply echoes 187.
		try {
			const resp = await this.sendAndWait(
				Cmd.NONE,
				HEARTBEAT_SERIAL,
				Buffer.from([0x00]),
				timeoutMs,
			);
			if (resp.status !== 0) {
				throw new Error(`握手失败：status=${resp.status}`);
			}
		} catch (err) {
			// Do not leave a half-open socket behind when the handshake fails.
			this.destroySocket();
			throw err;
		}
	}

	private destroySocket(): void {
		const socket = this.socket;
		this.socket = null;
		this.connected = false;
		if (socket) {
			socket.removeAllListeners();
			socket.on("error", () => undefined);
			socket.destroy();
		}
	}

	private onSocketClose(socket: net.Socket): void {
		if (socket !== this.socket) return;
		this.socket = null;
		this.connected = false;
		const reason = this.lastSocketError
			? `连接中断：${this.lastSocketError.message}`
			: "笔已关闭连接";
		for (const [serial, req] of this.pending) {
			window.clearTimeout(req.timer);
			req.reject(new Error(reason));
			this.pending.delete(serial);
		}
		const dl = this.activeDownload;
		if (dl) {
			const complete =
				dl.expectedSize !== undefined
					? dl.received === dl.expectedSize
					: dl.received > 0;
			if (complete) this.finishDownload(dl, null);
			else {
				this.finishDownload(
					dl,
					new Error(
						`下载中断：已收到 ${dl.received} 字节，期望 ${dl.expectedSize ?? "?"} 字节`,
					),
				);
			}
		}
		this.emit("closed");
	}

	async ensureConnected(): Promise<void> {
		if (!this.connected || !this.socket) await this.connect();
	}

	async close(): Promise<void> {
		this.stopHeartbeat();
		for (const [serial, req] of this.pending) {
			window.clearTimeout(req.timer);
			req.reject(new Error("连接已关闭"));
			this.pending.delete(serial);
		}
		if (this.activeDownload) this.finishDownload(this.activeDownload, new Error("连接已关闭"));
		this.destroySocket();
	}

	// -- frame pump ---------------------------------------------------------

	private onData(chunk: Buffer): void {
		this.reader.feed(chunk);
		for (;;) {
			const frame = this.reader.nextFrame();
			if (!frame) break;
			this.dispatch(frame);
		}
	}

	private dispatch(frame: PenFrame): void {
		if (frame.kind === "notif") {
			this.emit("notification", frame);
			return;
		}
		if (frame.kind !== "resp") return;

		const dl = this.activeDownload;
		if (dl && frame.serial === dl.serial) {
			if (frame.dataType === 2) {
				dl.received += frame.data.length;
				dl.hash.update(frame.data);
				dl.stream.write(frame.data);
				if (dl.idleTimer) window.clearTimeout(dl.idleTimer);
				dl.idleTimer = window.setTimeout(
					() => this.finishDownload(dl, new Error(`下载超时（已收到 ${dl.received} 字节）`)),
					30000,
				);
			} else {
				// data_type 0/1 terminates the transfer without an EOF.
				this.finishDownload(dl, null);
			}
			return;
		}

		const req = this.pending.get(frame.serial);
		if (req) {
			window.clearTimeout(req.timer);
			this.pending.delete(frame.serial);
			req.resolve(frame);
			return;
		}
		if (frame.serial === HEARTBEAT_SERIAL) {
			this.hbAwaiting = false;
			this.hbMissed = 0;
		}
		// Responses for timed-out serials are ignored.
	}

	private nextSerial(): number {
		this.serial = (this.serial + 1) >>> 0;
		if (this.serial === 0 || this.serial === HEARTBEAT_SERIAL) this.serial += 1;
		return this.serial;
	}

	private sendAndWait(
		cmd: number,
		serial: number,
		payload: Buffer,
		timeoutMs: number,
	): Promise<RespFrame> {
		return new Promise<RespFrame>((resolve, reject) => {
			const socket = this.socket;
			if (!socket || !this.connected) {
				reject(new Error("未连接扫译笔"));
				return;
			}
			const timer = window.setTimeout(() => {
				this.pending.delete(serial);
				reject(new Error(`请求超时（cmd=${cmd}，serial=${serial}）`));
			}, timeoutMs);
			this.pending.set(serial, { resolve, reject, timer });
			try {
				socket.write(buildRequest(cmd, serial, payload, this.uid));
			} catch (err) {
				window.clearTimeout(timer);
				this.pending.delete(serial);
				reject(err instanceof Error ? err : new Error(String(err)));
			}
		});
	}

	// -- high level requests ------------------------------------------------

	async request(
		cmd: number,
		data: Buffer | Uint8Array | string = "0x00",
		timeoutMs = 5000,
	): Promise<RespFrame> {
		await this.ensureConnected();
		const payload = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
		return this.sendAndWait(cmd, this.nextSerial(), payload, timeoutMs);
	}

	/** Send a fire-and-forget command (the pen never answers SYNC_COMPLETE). */
	async sendAndForget(
		cmd: number,
		data: Buffer | Uint8Array | string,
		settleMs = 800,
	): Promise<void> {
		await this.ensureConnected();
		const socket = this.socket;
		if (!socket) throw new Error("未连接扫译笔");
		const payload = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
		socket.write(buildRequest(cmd, this.nextSerial(), payload, this.uid));
		await new Promise<void>((resolve) => window.setTimeout(resolve, settleMs));
	}

	/**
	 * Delete items from the pen with SYNC_COMPLETE (cmd 15, delete:true).
	 * The pen never answers cmd 15, so after sending the deletes this polls
	 * CHECK_SYNC until the pending counts drop as expected. Throws
	 * DeleteNotConfirmedError when the pen still lists the items after
	 * verifyTimeoutMs (or cannot be reached during verification).
	 */
	async deleteItems(items: PenDeleteItem[], options: DeleteItemsOptions = {}): Promise<void> {
		if (items.length === 0) return;
		const chunkSize = Math.max(1, options.chunkSize ?? 25);
		const settleMs = options.settleMs ?? 80;
		const verifyTimeoutMs = options.verifyTimeoutMs ?? 8000;
		const pollMs = options.pollMs ?? 350;
		const seconds = Math.max(1, Math.round(verifyTimeoutMs / 1000));
		const requested = new Set(items.map((item) => `${item.type}:${item.id}`));

		const byType = new Map<number, PenDeleteItem[]>();
		for (const item of items) {
			const list = byType.get(item.type) ?? [];
			list.push(item);
			byType.set(item.type, list);
		}

		// Group by type like the official app, and split large groups so no
		// single frame grows very large.
		for (const group of byType.values()) {
			for (let i = 0; i < group.length; i += chunkSize) {
				const chunk = group.slice(i, i + chunkSize).map((item) => ({
					id: item.id,
					type: item.type,
					delete: true,
					cmdSent: false,
				}));
				await this.sendAndForget(Cmd.SYNC_COMPLETE, JSON.stringify(chunk), settleMs);
			}
		}

		// The pen never acknowledges cmd 15, and counts alone cannot tell
		// whether a requested id was ever on the pen, so list the affected
		// types and wait until none of the requested ids is still present.
		const previousTimeout = this.connectionTimeoutMs;
		this.connectionTimeoutMs = Math.min(previousTimeout, 2000);
		const deadline = Date.now() + verifyTimeoutMs;
		let remaining = requested.size;
		let lastError = "";
		try {
			for (;;) {
				const remainingMs = deadline - Date.now();
				if (remainingMs <= 0) break;
				const requestTimeout = Math.max(250, Math.min(1500, remainingMs));
				try {
					const present = new Set<string>();
					if (byType.has(0)) {
						for (const it of await this.syncExcerpts(requestTimeout)) present.add(`0:${it.id}`);
					}
					if (byType.has(1)) {
						for (const it of await this.syncVocabulary(requestTimeout)) present.add(`1:${it.id}`);
					}
					if (byType.has(2)) {
						for (const it of await this.syncRecordings(requestTimeout)) present.add(`2:${it.id}`);
					}
					remaining = 0;
					for (const key of requested) {
						if (present.has(key)) remaining += 1;
					}
					if (remaining === 0) return;
					lastError = "";
					if (Date.now() >= deadline) break;
				} catch (err) {
					lastError = err instanceof Error ? err.message : String(err);
				}
				const sleepMs = Math.min(pollMs, Math.max(0, deadline - Date.now()));
				if (sleepMs > 0) await new Promise<void>((resolve) => window.setTimeout(resolve, sleepMs));
			}
		} finally {
			this.connectionTimeoutMs = previousTimeout;
		}

		throw new DeleteNotConfirmedError(
			remaining,
			seconds,
			lastError ? `扫译笔未确认删除：${lastError}` : undefined,
		);
	}

	private parseJson<T>(data: Buffer, label: string): T {
		let text = data.toString("utf8");
		while (text.endsWith("\u0000")) text = text.slice(0, -1);
		text = text.trim();
		if (!text) throw new Error(`${label}：笔返回了空内容`);
		try {
			return JSON.parse(text) as T;
		} catch (err) {
			throw new Error(`${label}：无法解析笔返回的 JSON（${(err as Error).message}）`);
		}
	}

	async deviceInfo(): Promise<PenDeviceInfo> {
		const resp = await this.request(Cmd.GET_DEVICE_INFO, "0x00");
		if (resp.status !== 0) throw new Error(`GET_DEVICE_INFO 失败：status=${resp.status}`);
		return this.parseJson<PenDeviceInfo>(resp.data, "设备信息");
	}

	async checkSync(timeoutMs = 5000): Promise<SyncState[]> {
		const resp = await this.request(Cmd.CHECK_SYNC, "0x00", timeoutMs);
		if (resp.status !== 0) throw new Error(`CHECK_SYNC 失败：status=${resp.status}`);
		return this.parseJson<SyncState[]>(resp.data, "同步概况");
	}

	async syncExcerpts(timeoutMs = 10000): Promise<ExcerptItem[]> {
		const resp = await this.request(Cmd.SYNC_EXCERPT, "0x00", timeoutMs);
		if (resp.status !== 0) throw new Error(`SYNC_EXCERPT 失败：status=${resp.status}`);
		return this.parseJson<ExcerptItem[]>(resp.data, "摘抄列表");
	}

	async syncVocabulary(timeoutMs = 10000): Promise<VocabularyItem[]> {
		const resp = await this.request(Cmd.SYNC_VOCABULARY, "0x00", timeoutMs);
		if (resp.status !== 0) throw new Error(`SYNC_VOCABULARY 失败：status=${resp.status}`);
		return this.parseJson<VocabularyItem[]>(resp.data, "生词列表");
	}

	async syncRecordings(timeoutMs = 10000): Promise<RecordingItem[]> {
		const resp = await this.request(Cmd.SYNC_RECORDINGS, "0x00", timeoutMs);
		if (resp.status !== 0) throw new Error(`SYNC_RECORDINGS 失败：status=${resp.status}`);
		return this.parseJson<RecordingItem[]>(resp.data, "录音列表");
	}

	/**
	 * Download one recording. The pen closes the TCP connection after the last
	 * chunk; EOF with received === expectedSize is a normal, successful end.
	 * The next request transparently reconnects.
	 */
	async download(
		id: string,
		filePath: string,
		expectedSize?: number,
		timeoutMs = 30000,
	): Promise<DownloadResult> {
		await this.ensureConnected();
		const socket = this.socket;
		if (!socket) throw new Error("未连接扫译笔");
		const serial = this.nextSerial();
		await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
		const stream = fs.createWriteStream(filePath);
		const hash = createHash("md5");

		return await new Promise<DownloadResult>((resolve, reject) => {
			const dl: ActiveDownload = {
				serial,
				expectedSize,
				filePath,
				stream,
				hash,
				received: 0,
				idleTimer: null,
				settled: false,
				streamError: null,
				resolve,
				reject,
			};
			stream.on("error", (err: Error) => {
				dl.streamError = err;
				this.finishDownload(dl, err);
			});
			this.activeDownload = dl;
			dl.idleTimer = window.setTimeout(
				() => this.finishDownload(dl, new Error("下载超时：笔没有返回数据")),
				timeoutMs,
			);
			try {
				const payload = Buffer.from(`{"id": "${id}"}`, "utf8");
				socket.write(buildRequest(Cmd.DOWNLOAD, serial, payload, this.uid));
			} catch (err) {
				this.finishDownload(dl, err instanceof Error ? err : new Error(String(err)));
			}
		});
	}

	private finishDownload(dl: ActiveDownload, err: Error | null): void {
		if (dl.settled) return;
		dl.settled = true;
		if (dl.idleTimer) window.clearTimeout(dl.idleTimer);
		if (this.activeDownload === dl) this.activeDownload = null;
		const finalize = (): void => {
			const failure = err ?? dl.streamError;
			if (failure) {
				// Wait for the partial file to be removed before rejecting so callers
				// never observe leftover half-downloads.
				void fs.promises
					.unlink(dl.filePath)
					.catch(() => undefined)
					.then(() => dl.reject(failure));
				return;
			}
			dl.resolve({ bytes: dl.received, md5: dl.hash.digest("hex") });
		};
		if (dl.stream.destroyed || dl.stream.writableEnded) {
			finalize();
			return;
		}
		dl.stream.end(finalize);
	}

	// -- heartbeat ----------------------------------------------------------

	/**
	 * Send the handshake frame every interval as a keep-alive. Two consecutive
	 * intervals without the serial-187 reply means the link is dead.
	 */
	startHeartbeat(intervalMs = 4000, missLimit = 2): void {
		this.stopHeartbeat();
		this.hbAwaiting = false;
		this.hbMissed = 0;
		this.hbTimer = window.setInterval(() => {
			if (!this.connected || !this.socket) return;
			if (this.hbAwaiting) {
				this.hbMissed += 1;
				if (this.hbMissed >= missLimit) {
					this.stopHeartbeat();
					this.emit("heartbeatTimeout");
					this.destroySocket();
					return;
				}
			}
			this.hbAwaiting = true;
			try {
				this.socket.write(
					buildRequest(Cmd.NONE, HEARTBEAT_SERIAL, Buffer.from([0x00]), this.uid),
				);
			} catch {
				// The socket error/close handlers clean up.
			}
		}, intervalMs);
		const timer = this.hbTimer as unknown as { unref?: () => void };
		if (typeof timer.unref === "function") timer.unref();
	}

	stopHeartbeat(): void {
		if (this.hbTimer) {
			window.clearInterval(this.hbTimer);
			this.hbTimer = null;
		}
	}
}

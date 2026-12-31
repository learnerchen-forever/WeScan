import { PenClient } from "./penClient";

/** Disconnect a connection that has seen no pen activity for five minutes. */
export const IDLE_DISCONNECT_MS = 5 * 60 * 1000;

export interface PenConnectionOptions {
	idleMs?: number;
	now?: () => number;
	/** Called after an idle timeout closed the connection (not on manual close). */
	onIdleDisconnect?: () => void;
}

/**
 * One reusable connection to the device. Every operation through it resets the
 * idle timer; when the timer fires the socket is closed to save battery. The
 * manager view also closes it when that view closes. All timers use `window`
 * so the same code runs under Obsidian and the Node test harness.
 */
export class PenConnection {
	readonly idleMs: number;
	private readonly now: () => number;
	private readonly onIdleDisconnect?: () => void;

	private client: PenClient | null = null;
	private host = "";
	private port = 0;
	private uid = 0;
	private lastActivity = 0;
	private idleTimer: number | null = null;
	private closing = false;

	constructor(options: PenConnectionOptions = {}) {
		this.idleMs = options.idleMs ?? IDLE_DISCONNECT_MS;
		this.now = options.now ?? (() => Date.now());
		this.onIdleDisconnect = options.onIdleDisconnect;
	}

	get connected(): boolean {
		return this.client?.isConnected === true;
	}

	get addressLabel(): string {
		return this.client ? this.client.addressLabel : "";
	}

	/** Reuse the current connection or open a new one to host:port. */
	async acquire(host: string, port: number, uid: number): Promise<PenClient> {
		if (
			this.client &&
			this.client.isConnected &&
			this.host === host &&
			this.port === port &&
			this.uid === uid
		) {
			this.touch();
			return this.client;
		}
		await this.close();
		this.closing = false;
		const client = new PenClient(host, port, uid);
		await client.connect();
		// A close() may have been requested while connect() was in flight.
		if (this.closing) {
			await client.close();
			throw new Error("connection closed");
		}
		this.client = client;
		this.host = host;
		this.port = port;
		this.uid = uid;
		// Same keep-alive as the official app and PenSync, so the link stays
		// usable until the idle timer (or the view) closes it.
		client.startHeartbeat(4000, 2);
		client.on("closed", () => {
			if (this.client === client) this.clearTimer();
		});
		this.lastActivity = this.now();
		this.armTimer();
		return client;
	}

	/** Mark device activity; restarts the idle countdown. */
	touch(): void {
		if (!this.client) return;
		this.lastActivity = this.now();
		if (!this.client.isConnected) {
			this.clearTimer();
			return;
		}
		this.armTimer();
	}

	/** Close now (user closed the view, a live session started, plugin unloaded). */
	async close(): Promise<void> {
		this.closing = true;
		this.clearTimer();
		const client = this.client;
		this.client = null;
		this.host = "";
		this.port = 0;
		this.uid = 0;
		if (client) {
			client.removeAllListeners();
			client.on("error", () => undefined);
			await client.close();
		}
	}

	private clearTimer(): void {
		if (this.idleTimer !== null) {
			window.clearTimeout(this.idleTimer);
			this.idleTimer = null;
		}
	}

	private armTimer(): void {
		this.clearTimer();
		if (!this.client || !this.client.isConnected) return;
		const elapsed = this.now() - this.lastActivity;
		const wait = Math.max(0, this.idleMs - elapsed);
		this.idleTimer = window.setTimeout(() => {
			this.idleTimer = null;
			void this.disconnectForIdle();
		}, wait);
	}

	private async disconnectForIdle(): Promise<void> {
		if (!this.client || !this.client.isConnected) return;
		await this.close();
		this.onIdleDisconnect?.();
	}
}

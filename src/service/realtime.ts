import { EventEmitter } from "node:events";
import { NotifCode, NotifFrame } from "../protocol/frames";
import { PenClient } from "./penClient";

export type RealtimeEndReason = "pen-stopped" | "user" | "closed" | "timeout";

/**
 * Owns one long-lived pen connection in real-time-note mode:
 * keeps the link alive with heartbeats and re-emits the 0xFF notifications as
 *   "pen-start", "content" (text), "pen-stop", "ended" (reason).
 *
 * Events from PenClient are detached when the session ends, so a stale socket
 * can never deliver a late chunk to the note.
 */
export class RealtimeSession extends EventEmitter {
	private client: PenClient | null = null;

	constructor(private readonly openClient: () => Promise<PenClient>) {
		super();
	}

	get active(): boolean {
		return this.client !== null;
	}

	get addressLabel(): string {
		return this.client?.addressLabel ?? "";
	}

	/** Connect and start listening. Resolves once heartbeats are running. */
	async start(): Promise<void> {
		if (this.client) return;
		const client = await this.openClient();
		this.client = client;
		client.on("notification", (frame: NotifFrame) => this.onFrame(frame));
		client.on("closed", () => {
			void this.finish(client, "closed");
		});
		client.on("heartbeatTimeout", () => {
			void this.finish(client, "timeout");
		});
		client.startHeartbeat(4000, 2);
	}

	async stop(): Promise<void> {
		await this.finish(this.client, "user");
	}

	private onFrame(frame: NotifFrame): void {
		if (frame.code === NotifCode.REALTIME_START) {
			this.emit("pen-start");
		} else if (frame.code === NotifCode.REALTIME_CONTENT) {
			this.emit("content", frame.data.toString("utf8"));
		} else if (frame.code === NotifCode.REALTIME_STOP) {
			this.emit("pen-stop");
			void this.finish(this.client, "pen-stopped");
		}
	}

	private async finish(client: PenClient | null, reason: RealtimeEndReason): Promise<void> {
		if (!client || this.client !== client) return;
		this.client = null;
		client.removeAllListeners();
		client.on("error", () => undefined);
		await client.close();
		this.emit("ended", reason);
	}
}

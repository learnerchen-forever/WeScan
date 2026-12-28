import * as net from "node:net";
import * as os from "node:os";
import { DEFAULT_PORT } from "../protocol/frames";
import type { PenDeviceInfo } from "../types";
import { PenClient } from "./penClient";

export interface PenAddress {
	host: string;
	port: number;
}

export interface DiscoveredPen extends PenAddress {
	info: PenDeviceInfo;
}

export interface SweepProgress {
	done: number;
	total: number;
}

interface Subnet {
	address: string;
	netmask: string;
}

// -- IPv4 helpers -----------------------------------------------------------

function ipToInt(ip: string): number {
	const parts = ip.split(".").map((p) => Number(p));
	if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
		return 0;
	}
	return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function intToIp(value: number): string {
	return [24, 16, 8, 0].map((shift) => (value >>> shift) & 0xff).join(".");
}

/** Non-internal IPv4 interfaces (the pen is reached over WiFi / hotspot). */
export function localSubnets(): Subnet[] {
	const out: Subnet[] = [];
	const ifaces = os.networkInterfaces();
	for (const name of Object.keys(ifaces)) {
		for (const info of ifaces[name] ?? []) {
			const isV4 = info.family === "IPv4" || (info.family as unknown) === 4;
			if (!isV4 || info.internal) continue;
			if (info.address.startsWith("169.254.")) continue; // link-local, never the pen
			out.push({ address: info.address, netmask: info.netmask });
		}
	}
	return out;
}

/**
 * All candidate hosts in the subnets this machine is attached to, widened or
 * narrowed to a single /24 per interface so a scan stays around 254 probes.
 */
export function candidateHosts(subnets: Subnet[] = localSubnets()): string[] {
	const targets = new Set<string>();
	for (const subnet of subnets) {
		const ip = ipToInt(subnet.address);
		const mask = ipToInt(subnet.netmask);
		if (ip === 0 || mask === 0) continue;
		const network = (ip & mask) >>> 0;
		const size = (~mask >>> 0) + 1;
		let start: number;
		let end: number;
		if (size > 256) {
			// Wider than /24: only sweep the /24 around our own address.
			const base = (ip & 0xffffff00) >>> 0;
			start = base + 1;
			end = base + 254;
		} else {
			start = network + 1;
			end = network + size - 2;
		}
		for (let n = start; n <= end; n++) {
			const host = intToIp(n >>> 0);
			if (host === subnet.address) continue;
			targets.add(host);
		}
	}
	return [...targets];
}

/** Resolve whether a single TCP port accepts connections within timeoutMs. */
export function probePort(host: string, port: number, timeoutMs = 350): Promise<boolean> {
	return new Promise<boolean>((resolve) => {
		const socket = new net.Socket();
		let settled = false;
		const finish = (ok: boolean): void => {
			if (settled) return;
			settled = true;
			socket.destroy();
			resolve(ok);
		};
		socket.setTimeout(timeoutMs);
		socket.once("connect", () => finish(true));
		socket.once("timeout", () => finish(false));
		socket.once("error", () => finish(false));
		socket.connect(port, host);
	});
}

/**
 * Connect + handshake + GET_DEVICE_INFO. Returns the pen's device info when
 * the host really speaks the pen protocol, otherwise null.
 */
export async function verifyPen(
	host: string,
	port = DEFAULT_PORT,
	timeoutMs = 4000,
	uid = 1,
): Promise<PenDeviceInfo | null> {
	if (!host) return null;
	const client = new PenClient(host, port, uid);
	client.connectionTimeoutMs = timeoutMs;
	try {
		await client.connect(timeoutMs);
	} catch {
		await client.close();
		return null;
	}
	try {
		const info = await client.deviceInfo();
		return info && typeof info === "object" ? info : {};
	} catch {
		// Handshake succeeded: it is a pen even if GET_DEVICE_INFO misbehaves.
		return {};
	} finally {
		await client.close();
	}
}

export interface DiscoverOptions {
	preferred?: Partial<PenAddress>;
	port?: number;
	uid?: number;
	timeoutMs?: number;
	concurrency?: number;
	onStatus?: (message: "verifying-saved" | "scanning" | "verifying-candidate", detail?: SweepProgress) => void;
}

export interface DiscoverResult {
	pen: DiscoveredPen | null;
	/** Every host that had the port open, handy for diagnostics. */
	openHosts: string[];
}

/**
 * Discover the pen without user input:
 *   1. try the remembered / configured address first (fast path);
 *   2. sweep port 12345 across local IPv4 subnets;
 *   3. verify each host with a real handshake + GET_DEVICE_INFO.
 */
export async function discoverPen(options: DiscoverOptions = {}): Promise<DiscoverResult> {
	const port = options.port ?? DEFAULT_PORT;
	const uid = options.uid ?? 1;
	const preferred = options.preferred;
	const openHosts: string[] = [];

	if (preferred?.host) {
		options.onStatus?.("verifying-saved");
		// Keep the stale-address check short: on a LAN the pen answers in milliseconds,
		// and when DHCP gave it a new address we want to move on to the sweep quickly.
		const info = await verifyPen(
			preferred.host,
			preferred.port ?? port,
			Math.min(options.timeoutMs ?? 4000, 1500),
			uid,
		);
		if (info) {
			return { pen: { host: preferred.host, port: preferred.port ?? port, info }, openHosts };
		}
	}

	options.onStatus?.("scanning");
	const hosts = candidateHosts();
	const open = await sweepHosts(hosts, port, options.concurrency ?? 64, 350, (progress) =>
		options.onStatus?.("scanning", progress),
	);

	for (const host of open) {
		openHosts.push(host);
		if (preferred?.host === host && (preferred.port ?? port) === port) continue;
		options.onStatus?.("verifying-candidate");
		const info = await verifyPen(host, port, options.timeoutMs ?? 4000, uid);
		if (info) return { pen: { host, port, info }, openHosts };
	}
	return { pen: null, openHosts };
}

export async function sweepHosts(
	hosts: string[],
	port: number,
	concurrency = 64,
	timeoutMs = 350,
	onProgress?: (progress: SweepProgress) => void,
): Promise<string[]> {
	const open: string[] = [];
	let next = 0;
	let done = 0;
	const total = hosts.length;
	const workerCount = Math.max(1, Math.min(concurrency, total));

	const workers: Promise<void>[] = [];
	for (let i = 0; i < workerCount; i++) {
		workers.push(
			(async () => {
				for (;;) {
					const index = next++;
					if (index >= hosts.length) return;
					const host = hosts[index];
					const ok = await probePort(host, port, timeoutMs);
					done += 1;
					if (ok) open.push(host);
					onProgress?.({ done, total });
				}
			})(),
		);
	}
	await Promise.all(workers);
	return open;
}

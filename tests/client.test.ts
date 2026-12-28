import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { PenClient } from "../src/service/penClient";
import { RealtimeSession } from "../src/service/realtime";
import { Cmd } from "../src/protocol/frames";
import { MockPenServer } from "./mockPen";
import { md5Hex } from "../src/protocol/codec";

const sampleContent = "omen. Her Ladyships he'ey en. Her Ladyship wa dcs poor viriar spellf ea afiaid we may  ";
const recordingBytes = Buffer.concat([
	Buffer.from([0xff, 0xf3, 0x88, 0xc4]),
	Buffer.alloc(25340, 0x5a),
]);
const recordingHash = md5Hex(recordingBytes);

const server = new MockPenServer({
	excerpts: [
		{
			id: "a5a22646-fd62-4913-8a29-fb0d27395e85",
			title: "20261227_162504",
			size: Buffer.byteLength(sampleContent, "utf8"),
			hash: md5Hex(sampleContent),
			content: sampleContent,
			create_time: 1798359904,
			update_time: 0,
		},
	],
	recordings: [
		{
			id: "7bb51ede-3976-4629-8984-e81feea6c067",
			name: "EverSCANPro_20261227_162858.mp3",
			hash: recordingHash,
			size: recordingBytes.length,
			format: 2,
		},
	],
	recordingBytes,
});

function wait(ms: number): Promise<void> {
	return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function main(): Promise<void> {
	await server.start();
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wescan-test-"));
	const client = new PenClient("127.0.0.1", server.port, 1);

	// connect + handshake
	await client.connect();
	assert.equal(client.isConnected, true);

	// device info + sync states
	const info = await client.deviceInfo();
	assert.equal(info.device_model, "YX-C02");
	const states = await client.checkSync();
	assert.deepEqual(
		states.map((s) => [s.type, s.count]),
		[
			[0, 1],
			[1, 0],
			[2, 1],
		],
	);
	const excerpts = await client.syncExcerpts();
	assert.equal(excerpts.length, 1);
	assert.equal(excerpts[0].content, sampleContent);
	const recordings = await client.syncRecordings();
	assert.equal(recordings.length, 1);
	assert.equal(recordings[0].size, recordingBytes.length);

	// download: pen closes the socket after the last chunk; EOF with full size succeeds
	const target = path.join(tmpDir, "rec.mp3");
	const dl = await client.download(recordings[0].id, target, recordings[0].size);
	assert.equal(dl.bytes, recordingBytes.length);
	assert.equal(dl.md5, recordingHash);
	assert.deepEqual(fs.readFileSync(target), recordingBytes);

	// after EOF the next request reconnects transparently
	const statesAfter = await client.checkSync();
	assert.equal(statesAfter[0].count, 1);
	assert.equal(client.isConnected, true);

	// download with wrong expected size must fail with an incomplete error
	const badTarget = path.join(tmpDir, "rec-bad.mp3");
	await assert.rejects(
		() => client.download(recordings[0].id, badTarget, recordingBytes.length + 1),
		/下载中断/,
	);
	assert.equal(fs.existsSync(badTarget), false, "partial file removed");

	// SYNC_COMPLETE: fire-and-forget, pen deletes the excerpt and never answers
	await client.sendAndForget(
		Cmd.SYNC_COMPLETE,
		Buffer.from(
			JSON.stringify([
				{ id: excerpts[0].id, type: 0, delete: true, cmdSent: false },
				{ id: recordings[0].id, type: 2, delete: true, cmdSent: false },
			]),
			"utf8",
		),
		300,
	);
	assert.equal(server.syncCompletePayloads.length, 1);
	const afterDelete = await client.checkSync();
	assert.deepEqual(
		afterDelete.map((s) => s.count),
		[0, 0, 0],
	);
	await client.close();

	// heartbeat: mock acks cmd 0 / serial 187, so no timeout fires
	const hbClient = new PenClient("127.0.0.1", server.port, 1);
	await hbClient.connect();
	let timedOut = false;
	hbClient.on("heartbeatTimeout", () => {
		timedOut = true;
	});
	hbClient.startHeartbeat(60, 2);
	await wait(320);
	assert.equal(timedOut, false, "heartbeat must stay alive while acks arrive");
	hbClient.stopHeartbeat();
	await hbClient.close();

	// handshake timeout: a plain TCP server that never answers
	const deadServer = (await import("node:net")).createServer((socket) => {
		socket.on("data", () => undefined); // swallow, never answer
	});
	await new Promise<void>((resolve) => deadServer.listen(0, "127.0.0.1", resolve));
	const deadAddr = deadServer.address();
	const deadPort = typeof deadAddr === "object" && deadAddr ? deadAddr.port : 0;
	const deadClient = new PenClient("127.0.0.1", deadPort, 1);
	deadClient.connectionTimeoutMs = 400;
	await assert.rejects(() => deadClient.connect(400), /请求超时/);
	assert.equal(deadClient.isConnected, false, "failed handshake must not leave a live socket");
	await deadClient.close();
	await new Promise<void>((resolve) => deadServer.close(() => resolve()));

	// real-time note: 50 → 51 ×3 (one duplicate) → 52; session ends on 52
	const contents: string[] = [];
	const rtClientHolder: { client: PenClient | null } = { client: null };
	const session = new RealtimeSession(async () => {
		const c = new PenClient("127.0.0.1", server.port, 1);
		await c.connect();
		rtClientHolder.client = c;
		return c;
	});
	const ended = new Promise<string>((resolve) => session.on("ended", (reason: string) => resolve(reason)));
	const started = new Promise<void>((resolve) => session.on("pen-start", () => resolve()));
	session.on("content", (text: string) => contents.push(text));
	await session.start();
	server.pushNotif(50);
	await started;
	server.pushNotif(51, Buffer.from("Yes, it's indulgent of me,", "utf8"));
	server.pushNotif(51, Buffer.from("Yes, it's indulgent of me,", "utf8"));
	server.pushNotif(51, Buffer.from("know.... I suppose", "utf8"));
	server.pushNotif(52);
	const reason = await ended;
	assert.equal(reason, "pen-stopped");
	assert.deepEqual(contents, [
		"Yes, it's indulgent of me,",
		"Yes, it's indulgent of me,",
		"know.... I suppose",
	]);
	assert.equal(session.active, false);
	assert.equal(rtClientHolder.client?.isConnected, false);

	await server.stop();
	fs.rmSync(tmpDir, { recursive: true, force: true });
	process.stdout.write("PASS client.test\n");
}

// Exported so tests/run.mjs can await async test files before exiting.
export const done = main().catch((err) => {
	console.error(err);
	process.exit(1);
});

import assert from "node:assert/strict";
import { PenConnection } from "../src/service/connection";
import { MockPenServer } from "./mockPen";

function wait(ms: number): Promise<void> {
	return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function main(): Promise<void> {
	const server = new MockPenServer();
	await server.start();
	let idleCalls = 0;
	const conn = new PenConnection({
		idleMs: 200,
		onIdleDisconnect: () => {
			idleCalls += 1;
		},
	});

	// acquire connects once and reuses the same client for the same address
	const first = await conn.acquire("127.0.0.1", server.port, 1);
	assert.equal(conn.connected, true);
	const again = await conn.acquire("127.0.0.1", server.port, 1);
	assert.equal(again, first, "reuses the live connection");

	// activity keeps the connection alive past the idle window
	await wait(100);
	conn.touch();
	await wait(120);
	assert.equal(conn.connected, true, "touch resets the idle countdown");

	// no activity for the full window closes it and reports idle
	await wait(220);
	assert.equal(conn.connected, false, "idle timeout closes the socket");
	assert.equal(idleCalls, 1);

	// a later acquire opens a fresh connection
	const third = await conn.acquire("127.0.0.1", server.port, 1);
	assert.notEqual(third, first);
	assert.equal(conn.connected, true);

	// manual close does not fire the idle callback and cannot fire later
	await conn.close();
	assert.equal(conn.connected, false);
	await wait(240);
	assert.equal(idleCalls, 1, "manual close suppresses the idle callback");

	await server.stop();
	process.stdout.write("PASS connection.test\n");
}

export const done = main().catch((err) => {
	console.error(err);
	process.exit(1);
});

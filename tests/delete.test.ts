import assert from "node:assert/strict";
import { DeleteNotConfirmedError, PenClient } from "../src/service/penClient";
import { MockPenServer } from "./mockPen";

function makeServer(): MockPenServer {
	return new MockPenServer({
		excerpts: [
			{ id: "ex-1", title: "one", content: "one", size: 3, create_time: 1 },
			{ id: "ex-2", title: "two", content: "two", size: 3, create_time: 2 },
			{ id: "ex-3", title: "three", content: "three", size: 5, create_time: 3 },
		],
		vocabulary: [
			{ id: "vo-1", key: "alpha", value: "a", create_time: 1 },
			{ id: "vo-2", key: "beta", value: "b", create_time: 2 },
		],
		recordings: [{ id: "rec-1", name: "one.mp3", hash: "x", size: 4, format: 2 }],
		recordingBytes: Buffer.from("mock"),
	});
}

function counts(states: Array<{ type: number; count: number }>): number[] {
	const out = [0, 0, 0];
	for (const state of states) out[state.type] = state.count;
	return out;
}

async function main(): Promise<void> {
	// -- chunked delete with verification ---------------------------------------
	{
		const server = makeServer();
		await server.start();
		const client = new PenClient("127.0.0.1", server.port, 1);
		await client.connect();
		const items = [
			{ id: "ex-1", type: 0 },
			{ id: "ex-2", type: 0 },
			{ id: "ex-3", type: 0 },
			{ id: "vo-1", type: 1 },
			{ id: "vo-2", type: 1 },
			{ id: "rec-1", type: 2 },
		];
		await client.deleteItems(items, {
			chunkSize: 2,
			settleMs: 5,
			pollMs: 10,
			verifyTimeoutMs: 1000,
		});
		assert.equal(server.deleted.length, 6);
		assert.deepEqual(counts(await client.checkSync()), [0, 0, 0]);

		// grouped by type and split into chunks of at most 2: 3 ex -> 2, 2 vo -> 1, 1 rec -> 1
		assert.equal(server.syncCompletePayloads.length, 4);
		const sentIds: string[] = [];
		for (const payload of server.syncCompletePayloads) {
			const parsed = JSON.parse(payload) as Array<{
				id: string;
				type: number;
				delete: boolean;
				cmdSent: boolean;
			}>;
			assert.ok(parsed.length <= 2, "chunk respects chunkSize");
			for (const item of parsed) {
				assert.equal(item.delete, true);
				assert.equal(item.cmdSent, false);
				sentIds.push(item.id);
			}
		}
		assert.deepEqual(sentIds.sort(), items.map((it) => it.id).sort());
		await client.close();
		await server.stop();
		process.stdout.write("ok deleteItems chunked + verified\n");
	}

	// -- partial delete + phantom ids disappear harmlessly ----------------------
	{
		const server = makeServer();
		await server.start();
		const client = new PenClient("127.0.0.1", server.port, 1);
		await client.connect();
		await client.deleteItems(
			[
				{ id: "ex-1", type: 0 }, // exists
				{ id: "missing-id", type: 0 }, // already gone / never on pen
				{ id: "vo-2", type: 1 },
			],
			{ chunkSize: 10, settleMs: 5, pollMs: 10, verifyTimeoutMs: 1000 },
		);
		assert.deepEqual(counts(await client.checkSync()), [2, 1, 1]);
		await client.close();
		await server.stop();
		process.stdout.write("ok deleteItems partial + phantom id\n");
	}

	// -- pen ignores the delete: rejection, nothing marked ----------------------
	{
		const server = makeServer();
		server.ignoreDeletes = true;
		await server.start();
		const client = new PenClient("127.0.0.1", server.port, 1);
		await client.connect();
		await assert.rejects(
			() =>
				client.deleteItems([{ id: "ex-1", type: 0 }], {
					chunkSize: 10,
					settleMs: 5,
					pollMs: 20,
					verifyTimeoutMs: 250,
				}),
			(err: unknown) => err instanceof DeleteNotConfirmedError && err.remaining === 1,
		);
		assert.equal(server.deleted.length, 0);
		assert.deepEqual(counts(await client.checkSync()), [3, 2, 1]);
		await client.close();
		await server.stop();
		process.stdout.write("ok deleteItems rejects when pen keeps listing items\n");
	}

	// -- empty delete is a no-op ------------------------------------------------
	{
		const server = makeServer();
		await server.start();
		const client = new PenClient("127.0.0.1", server.port, 1);
		await client.connect();
		await client.deleteItems([]);
		assert.equal(server.syncCompletePayloads.length, 0);
		assert.deepEqual(counts(await client.checkSync()), [3, 2, 1]);
		await client.close();
		await server.stop();
		process.stdout.write("ok deleteItems empty\n");
	}

	process.stdout.write("PASS delete.test\n");
}

// Exported so tests/run.mjs can await async test files before exiting.
export const done = main().catch((err) => {
	console.error(err);
	process.exit(1);
});

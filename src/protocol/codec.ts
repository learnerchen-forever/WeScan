import { createHash, createHmac } from "node:crypto";

/** HMAC key used by the pen's request signature. */
export const AUTH_KEY = Buffer.from("v*9unpA!r8-H$UoL", "utf8");
/** Fixed prefix mixed into the HMAC message. */
export const AUTH_SALT = "WKpLCoJusoJqDwMu";

/** FNV-1a 32-bit hash (unsigned). */
export function fnv1a32(data: Uint8Array): number {
	let hash = 0x811c9dc5;
	for (let i = 0; i < data.length; i++) {
		hash ^= data[i];
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return hash >>> 0;
}

/** Lower-case hex md5 over the UTF-8 bytes of a string, or the raw bytes given. */
export function md5Hex(data: string | Uint8Array): string {
	return createHash("md5").update(data).digest("hex");
}

/** HMAC-MD5 over the decimal-string message the pen expects. */
export function hmacMd5(uid: number, timestamp: number): Buffer {
	const message = `${AUTH_SALT}${uid}${timestamp}`;
	return createHmac("md5", AUTH_KEY).update(message, "utf8").digest();
}

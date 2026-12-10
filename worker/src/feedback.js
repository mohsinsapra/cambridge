// POST /feedback: in-app feedback from the CamBridge iPhone and Mac apps.
// Native apps send no Origin and cannot solve Turnstile, so abuse is limited by
// strict validation, a small app header, a bounded body and a per-IP daily cap
// (IP stored only as a keyed hash for one day).

export const FEEDBACK_APP_HEADER = "X-CamBridge-App";
const VALID_APPS = new Set(["ios", "mac"]);
const VALID_SOURCES = new Set(["auto_prompt", "settings"]);
const MAX_PER_IP_PER_DAY = 20;

function str(v, max) {
	if (typeof v !== "string") return null;
	const s = v.trim();
	if (!s) return null;
	return s.length > max ? s.slice(0, max) : s;
}

export function validateFeedback(data) {
	if (data === null || typeof data !== "object" || Array.isArray(data)) return { error: "Body must be a JSON object." };
	if (!VALID_APPS.has(data.app)) return { error: 'app must be "ios" or "mac".' };
	const rating = Number(data.rating);
	if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: "rating must be an integer 1-5." };
	const count = Number.isInteger(data.recordings_count) && data.recordings_count >= 0 ? Math.min(data.recordings_count, 1e6) : null;
	return {
		value: {
			app: data.app,
			rating,
			text: str(data.text, 1000),
			app_version: str(data.app_version, 32),
			build: str(data.build, 16),
			recordings_count: count,
			source: VALID_SOURCES.has(data.source) ? data.source : null,
			install_id: str(data.install_id, 64),
		},
	};
}

// Keyed hash (HMAC) so the stored value cannot be reversed by hashing every IP.
async function hmacHex(key, s) {
	const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(s));
	return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const MAX_BODY = 8192;

// Reads at most MAX_BODY bytes from the stream, whatever Content-Length says.
async function readBoundedText(request) {
	if (!request.body) return "";
	const reader = request.body.getReader();
	const chunks = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > MAX_BODY) {
			await reader.cancel();
			return null;
		}
		chunks.push(value);
	}
	const buf = new Uint8Array(size);
	let off = 0;
	for (const c of chunks) {
		buf.set(c, off);
		off += c.byteLength;
	}
	return new TextDecoder().decode(buf);
}

function json(body, status) {
	return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

export async function handleFeedback(request, env) {
	if (request.headers.get(FEEDBACK_APP_HEADER) !== "1") return json({ ok: false, error: "Forbidden." }, 403);
	if (!env.FEEDBACK_IP_SALT) return json({ ok: false, error: "Not configured." }, 503);
	const raw = await readBoundedText(request);
	if (raw === null) return json({ ok: false, error: "Too large." }, 413);
	let data;
	try {
		data = JSON.parse(raw);
	} catch {
		return json({ ok: false, error: "Body must be valid JSON." }, 400);
	}
	const { value, error } = validateFeedback(data);
	if (error) return json({ ok: false, error }, 400);

	const day = new Date().toISOString().slice(0, 10);
	const ipHash = await hmacHex(env.FEEDBACK_IP_SALT, `${request.headers.get("CF-Connecting-IP") || ""}|${day}`);
	try {
		// Check and insert in one statement, so parallel requests cannot pass the cap together.
		const res = await env.DB.prepare(
			`INSERT INTO app_feedback (app, rating, text, app_version, build, recordings_count, source, install_id, country, ip_hash)
			 SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
			 WHERE (SELECT COUNT(*) FROM app_feedback WHERE ip_hash = ?) < ?`
		)
			.bind(value.app, value.rating, value.text, value.app_version, value.build, value.recordings_count, value.source, value.install_id, (request.cf && request.cf.country) || null, ipHash, ipHash, MAX_PER_IP_PER_DAY)
			.run();
		if (!res.meta || res.meta.changes !== 1) return json({ ok: false, error: "Too many requests." }, 429);
		// The hash is only needed for today's cap: clear it on older rows.
		await env.DB.prepare("UPDATE app_feedback SET ip_hash = NULL WHERE ip_hash IS NOT NULL AND created_at < datetime('now', '-1 day')").run();
	} catch {
		return json({ ok: false, error: "Could not store feedback." }, 500);
	}
	return json({ ok: true }, 200);
}

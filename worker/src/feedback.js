// POST /feedback: in-app feedback from the CamBridge iPhone and Mac apps.
// Native apps send no Origin and cannot solve Turnstile, so abuse is limited by
// strict validation, a small app header and a per-IP daily cap.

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

async function sha256(s) {
	const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
	return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function json(body, status) {
	return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

export async function handleFeedback(request, env) {
	if (request.headers.get(FEEDBACK_APP_HEADER) !== "1") return json({ ok: false, error: "Forbidden." }, 403);
	if (Number(request.headers.get("Content-Length") || 0) > 8192) return json({ ok: false, error: "Too large." }, 413);
	let data;
	try {
		data = await request.json();
	} catch {
		return json({ ok: false, error: "Body must be valid JSON." }, 400);
	}
	const { value, error } = validateFeedback(data);
	if (error) return json({ ok: false, error }, 400);

	const day = new Date().toISOString().slice(0, 10);
	const ipHash = await sha256(`${request.headers.get("CF-Connecting-IP") || ""}|${day}`);
	try {
		const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM app_feedback WHERE ip_hash = ?").bind(ipHash).first();
		if (row && row.n >= MAX_PER_IP_PER_DAY) return json({ ok: false, error: "Too many requests." }, 429);
		await env.DB.prepare(
			"INSERT INTO app_feedback (app, rating, text, app_version, build, recordings_count, source, install_id, country, ip_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
		)
			.bind(value.app, value.rating, value.text, value.app_version, value.build, value.recordings_count, value.source, value.install_id, (request.cf && request.cf.country) || null, ipHash)
			.run();
	} catch {
		return json({ ok: false, error: "Could not store feedback." }, 500);
	}
	return json({ ok: true }, 200);
}

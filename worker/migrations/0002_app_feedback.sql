-- In-app feedback from the CamBridge iPhone and Mac apps (POST /feedback).
CREATE TABLE IF NOT EXISTS app_feedback (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	created_at TEXT NOT NULL DEFAULT (datetime('now')),
	app TEXT NOT NULL,            -- "ios" | "mac"
	rating INTEGER NOT NULL,      -- 1..5
	text TEXT,                    -- optional, max 1000 chars
	app_version TEXT,
	build TEXT,
	recordings_count INTEGER,
	source TEXT,                  -- "auto_prompt" | "settings"
	install_id TEXT,              -- anonymous random per-install id (no personal data)
	country TEXT,                 -- Cloudflare country code
	ip_hash TEXT                  -- SHA-256 of IP + day, only for rate limiting
);
CREATE INDEX IF NOT EXISTS app_feedback_created ON app_feedback (created_at);
CREATE INDEX IF NOT EXISTS app_feedback_iphash ON app_feedback (ip_hash, created_at);

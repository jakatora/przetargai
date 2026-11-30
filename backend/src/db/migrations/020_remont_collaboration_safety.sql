CREATE TABLE IF NOT EXISTS remont_terms(uid TEXT PRIMARY KEY,version TEXT NOT NULL,accepted_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS remont_blocks(blocker TEXT NOT NULL,blocked TEXT NOT NULL,email TEXT NOT NULL,PRIMARY KEY(blocker,blocked));
CREATE TABLE IF NOT EXISTS remont_reports(id TEXT PRIMARY KEY,reporter TEXT NOT NULL,email TEXT NOT NULL,workspace TEXT NOT NULL,details TEXT NOT NULL,created_at TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',resolution TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS remont_moderation_blocks(subject TEXT NOT NULL,kind TEXT NOT NULL,reason TEXT NOT NULL,PRIMARY KEY(subject,kind));

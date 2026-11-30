-- Independent workspace tables; no existing PrzetargAI/Fitter data is changed.
CREATE TABLE IF NOT EXISTS remont_workspaces(id TEXT PRIMARY KEY,owner TEXT NOT NULL,operation TEXT NOT NULL,name TEXT NOT NULL,revision INTEGER NOT NULL,state TEXT NOT NULL,UNIQUE(owner,operation));
CREATE TABLE IF NOT EXISTS remont_members(workspace TEXT NOT NULL,uid TEXT NOT NULL,email TEXT NOT NULL,role TEXT NOT NULL,PRIMARY KEY(workspace,uid));
CREATE TABLE IF NOT EXISTS remont_invites(hash TEXT PRIMARY KEY,workspace TEXT NOT NULL,email TEXT NOT NULL,role TEXT NOT NULL,expires INTEGER NOT NULL,used_by TEXT);
CREATE TABLE IF NOT EXISTS remont_ocr_quota(uid TEXT NOT NULL,day TEXT NOT NULL,count INTEGER NOT NULL,PRIMARY KEY(uid,day));

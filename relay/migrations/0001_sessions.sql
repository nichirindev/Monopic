CREATE TABLE sessions (
  id TEXT PRIMARY KEY NOT NULL,
  people INTEGER NOT NULL CHECK (people BETWEEN 2 AND 3),
  rows INTEGER NOT NULL CHECK (rows BETWEEN people AND 4),
  expires_at INTEGER NOT NULL,
  submitted_turns INTEGER NOT NULL CHECK (submitted_turns BETWEEN 1 AND people),
  return_1 TEXT NOT NULL,
  return_2 TEXT,
  return_3 TEXT,
  frame_1 BLOB NOT NULL CHECK (length(frame_1) BETWEEN 1 AND 393216),
  frame_2 BLOB CHECK (length(frame_2) BETWEEN 1 AND 393216),
  frame_3 BLOB CHECK (length(frame_3) BETWEEN 1 AND 393216),
  frame_4 BLOB CHECK (length(frame_4) BETWEEN 1 AND 393216)
) STRICT;

CREATE INDEX sessions_expiry ON sessions (expires_at);

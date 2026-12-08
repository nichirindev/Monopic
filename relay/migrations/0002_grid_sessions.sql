CREATE TABLE grid_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  people INTEGER NOT NULL CHECK (people BETWEEN 2 AND 3),
  photos_per_person INTEGER NOT NULL CHECK (photos_per_person BETWEEN 1 AND 4),
  expires_at INTEGER NOT NULL
) STRICT;

CREATE INDEX grid_sessions_expiry ON grid_sessions (expires_at);

CREATE TABLE grid_turns (
  session_id TEXT NOT NULL REFERENCES grid_sessions(id) ON DELETE CASCADE,
  turn INTEGER NOT NULL CHECK (turn BETWEEN 1 AND 3),
  return_digest TEXT NOT NULL,
  frame_1 BLOB NOT NULL CHECK (length(frame_1) BETWEEN 1 AND 393216),
  frame_2 BLOB CHECK (length(frame_2) BETWEEN 1 AND 393216),
  frame_3 BLOB CHECK (length(frame_3) BETWEEN 1 AND 393216),
  frame_4 BLOB CHECK (length(frame_4) BETWEEN 1 AND 393216),
  PRIMARY KEY (session_id, turn)
) STRICT;

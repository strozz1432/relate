export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  adult_confirmed_at INTEGER      -- when this person confirmed they are 18 or older
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data_enc TEXT NOT NULL,
  onboarded_at INTEGER,
  ai_consent_at INTEGER
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  title TEXT NOT NULL,
  self_external_id TEXT NOT NULL,
  partner_external_id TEXT NOT NULL,
  self_name TEXT NOT NULL,
  partner_name TEXT NOT NULL,
  is_demo INTEGER NOT NULL DEFAULT 0,
  import_seq INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_import_at INTEGER
);
CREATE INDEX IF NOT EXISTS conversations_user ON conversations(user_id);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL,
  sender TEXT NOT NULL,            -- self | partner
  sent_at INTEGER NOT NULL,        -- unix seconds
  day TEXT NOT NULL,               -- YYYY-MM-DD in the exporter's local time
  clock TEXT NOT NULL,             -- HH:MM local
  kind TEXT NOT NULL,              -- text | voice | media
  body_enc TEXT NOT NULL,
  body_hash TEXT NOT NULL,
  edited_at INTEGER,
  removed_at INTEGER,              -- present in an earlier export, missing from a later one
  reply_to_external_id TEXT,
  import_seq INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT '',  -- which app it came from: telegram | whatsapp | instagram | tiktok
  UNIQUE (conversation_id, external_id)
);
-- A bubble can hold the same relationship's chats from several apps, one row per app.
CREATE TABLE IF NOT EXISTS conversation_sources (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  title TEXT NOT NULL,
  self_external_id TEXT NOT NULL,
  partner_external_id TEXT NOT NULL,
  added_at INTEGER NOT NULL,
  last_import_at INTEGER,
  PRIMARY KEY (conversation_id, source)
);

-- Single facts about this server. 'server_ai_owner' is the one account allowed to use the
-- server's own Claude access; it is set once and never passes to another account.
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Stages of the relationship as the AI reads them from the scores and events: a stretch of
-- days with a name. They are an interpretation, shown as stripes on the graph, and removable.
CREATE TABLE IF NOT EXISTS stages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  start_day TEXT NOT NULL,
  end_day TEXT NOT NULL,
  kind TEXT NOT NULL,
  confidence REAL NOT NULL,
  data_enc TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS stages_conv ON stages(conversation_id, start_day);

-- Private thoughts. The text is locked with a key made from the author's second password, which
-- is not stored anywhere; only the day and weight are readable, because they lower the score.
CREATE TABLE IF NOT EXISTS thought_vaults (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  salt TEXT NOT NULL,
  verifier TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS private_thoughts (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  weight INTEGER NOT NULL,
  data_enc TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS private_thoughts_conv ON private_thoughts(conversation_id, day);

-- A bubble's own AI key, encrypted: an Anthropic API key, a Claude subscription token, or a
-- key for another service (config then holds which service and which model).
CREATE TABLE IF NOT EXISTS ai_keys (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,              -- api-key | claude-token | openai
  config TEXT,                     -- JSON { provider, model } when kind is openai
  secret_enc TEXT NOT NULL,
  hint TEXT NOT NULL,              -- last four characters, for display
  added_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS messages_conv_time ON messages(conversation_id, sent_at);
CREATE INDEX IF NOT EXISTS messages_conv_day ON messages(conversation_id, day);

-- Deterministic per-day statistics (no AI involved).
CREATE TABLE IF NOT EXISTS daily_stats (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  stats TEXT NOT NULL,
  PRIMARY KEY (conversation_id, day)
);

-- One row per AI batch; context_enc is the rolling memory handed to the next batch.
CREATE TABLE IF NOT EXISTS analysis_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  from_day TEXT NOT NULL,
  to_day TEXT NOT NULL,
  last_message_id INTEGER NOT NULL,
  context_enc TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- AI evidence for a day. A very long day can be split across batches (part).
CREATE TABLE IF NOT EXISTS day_analysis (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  part INTEGER NOT NULL DEFAULT 0,
  batch_id INTEGER,
  message_count INTEGER NOT NULL,
  data_enc TEXT NOT NULL,
  stale INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (conversation_id, day, part)
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  category TEXT NOT NULL,
  severity INTEGER NOT NULL,       -- 1..5
  confidence REAL NOT NULL,        -- 0..1
  evidence_type TEXT NOT NULL,     -- direct | allegation | hypothetical | joke | interpretation | user
  people TEXT NOT NULL,            -- JSON array of self | partner
  message_ids TEXT NOT NULL,       -- JSON array of message row ids
  body_enc TEXT NOT NULL,          -- { title, explanation }
  source TEXT NOT NULL,            -- ai | user
  status TEXT NOT NULL DEFAULT 'active', -- active | dismissed
  user_edited INTEGER NOT NULL DEFAULT 0,
  needs_review INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS events_conv_day ON events(conversation_id, day);

CREATE TABLE IF NOT EXISTS daily_scores (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  overall REAL NOT NULL,
  affection REAL NOT NULL,
  trust REAL NOT NULL,
  communication REAL NOT NULL,
  conflict REAL NOT NULL,
  connection REAL NOT NULL,
  reconciliation REAL NOT NULL,
  intimacy REAL NOT NULL DEFAULT 65,
  factors_enc TEXT NOT NULL,
  PRIMARY KEY (conversation_id, day)
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  status TEXT NOT NULL,            -- running | done | failed | cancelled | interrupted
  done INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,              -- weekly | monthly
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  content_enc TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (conversation_id, kind, period_start)
);

-- Access to someone else's dashboard. The invite link carries the token; only its hash is stored.
CREATE TABLE IF NOT EXISTS shares (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL,              -- read | edit
  member_id TEXT REFERENCES users(id) ON DELETE CASCADE, -- null until accepted
  created_at INTEGER NOT NULL,
  accepted_at INTEGER
);
CREATE INDEX IF NOT EXISTS shares_owner ON shares(owner_id);
CREATE UNIQUE INDEX IF NOT EXISTS shares_pair ON shares(owner_id, member_id) WHERE member_id IS NOT NULL;

-- Entries the couple add themselves. They do not affect scores.
CREATE TABLE IF NOT EXISTS moments (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_id TEXT,
  day TEXT NOT NULL,
  body_enc TEXT NOT NULL,          -- { title, note }
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS moments_owner_day ON moments(owner_id, day);

-- Photo bytes live encrypted in DATA_DIR/photos/<id>; this row is the index.
CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  moment_id TEXT NOT NULL REFERENCES moments(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS photos_moment ON photos(moment_id);

-- A Telegram Business bot the owner connected to their own Telegram account.
CREATE TABLE IF NOT EXISTS telegram_links (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  link_code TEXT,
  code_at INTEGER,
  tg_user_id TEXT UNIQUE,
  tg_name_enc TEXT,
  connection_id TEXT,
  enabled INTEGER NOT NULL DEFAULT 0,
  watched_chat_id TEXT,
  tz TEXT,
  saved INTEGER NOT NULL DEFAULT 0,
  last_message_at INTEGER,
  auto_day TEXT                   -- local date of the last automatic daily reading
);

-- Chats the bot has seen activity in. Only the name and a counter: message text is kept
-- solely for the one chat the owner chose to watch.
CREATE TABLE IF NOT EXISTS telegram_chats (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chat_id TEXT NOT NULL,
  name_enc TEXT NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0,
  last_at INTEGER,
  PRIMARY KEY (user_id, chat_id)
);

CREATE TABLE IF NOT EXISTS analyst_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content_enc TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`;

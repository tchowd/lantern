-- lantern — greenfield schema
-- Run this once on the analytics Supabase project.
-- Writes go through the service-role key on the server, so RLS is on with
-- no anonymous policies (blocks all client-side access).
--
-- Every table (and the upsert_analytics_session function below) also GRANTs
-- service_role explicitly. As of Supabase's Data API access-control change,
-- neither is reachable through PostgREST by ANY role — including
-- service_role — without one, even though both exist fine in Postgres itself.
-- See: https://supabase.com/docs/guides/api/securing-your-api
--
-- Four tables additionally GRANT anon a column-scoped, read-only policy for
-- `lantern dashboard`'s optional ANALYTICS_SUPABASE_ANON_KEY deployment mode.
-- ip_address and user_id are deliberately excluded from that grant (both can
-- identify a real person). analytics_replay_chunks gets no anon grant at
-- all, ever — it holds full rrweb session recordings, not aggregates.

-- Pageviews + durations (one row per page visit)
CREATE TABLE IF NOT EXISTS analytics_visits (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  project TEXT NOT NULL,
  session_id TEXT NOT NULL,
  page_path TEXT,
  referrer TEXT,
  user_id TEXT,
  duration_seconds INTEGER,
  started_at TIMESTAMPTZ DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  country VARCHAR(100),
  region VARCHAR(100),
  city VARCHAR(100),
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  utm_content TEXT,
  utm_term TEXT,
  landing_page TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_analytics_visits_project ON analytics_visits(project);
CREATE INDEX IF NOT EXISTS idx_analytics_visits_session ON analytics_visits(session_id);
CREATE INDEX IF NOT EXISTS idx_analytics_visits_started_at ON analytics_visits(started_at);
CREATE INDEX IF NOT EXISTS idx_analytics_visits_country ON analytics_visits(country);

ALTER TABLE analytics_visits ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON analytics_visits TO service_role;

-- Read-only dashboard key: everything except user_id.
DROP POLICY IF EXISTS anon_read_analytics_visits ON analytics_visits;
CREATE POLICY anon_read_analytics_visits ON analytics_visits FOR SELECT TO anon USING (true);
GRANT SELECT (
  id, project, session_id, page_path, referrer, duration_seconds, started_at,
  ended_at, country, region, city, utm_source, utm_medium, utm_campaign,
  utm_content, utm_term, landing_page, created_at
) ON analytics_visits TO anon;

-- Session rollups + device / geo
CREATE TABLE IF NOT EXISTS analytics_sessions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  session_id VARCHAR(255) UNIQUE NOT NULL,
  user_agent TEXT,
  ip_address INET,
  country VARCHAR(100),
  region VARCHAR(100),
  city VARCHAR(100),
  latitude DECIMAL(10, 8),
  longitude DECIMAL(11, 8),
  referrer TEXT,
  device_type VARCHAR(50),
  browser VARCHAR(100),
  os VARCHAR(100),
  screen_width INTEGER,
  screen_height INTEGER,
  session_start TIMESTAMPTZ DEFAULT NOW(),
  session_end TIMESTAMPTZ,
  total_duration INTEGER DEFAULT 0,
  page_views INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_analytics_sessions_session_id ON analytics_sessions(session_id);
CREATE INDEX IF NOT EXISTS idx_analytics_sessions_session_start ON analytics_sessions(session_start);
CREATE INDEX IF NOT EXISTS idx_analytics_sessions_country ON analytics_sessions(country);

ALTER TABLE analytics_sessions ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON analytics_sessions TO service_role;

-- Read-only dashboard key: everything except ip_address.
DROP POLICY IF EXISTS anon_read_analytics_sessions ON analytics_sessions;
CREATE POLICY anon_read_analytics_sessions ON analytics_sessions FOR SELECT TO anon USING (true);
GRANT SELECT (
  id, session_id, user_agent, country, region, city, latitude, longitude,
  referrer, device_type, browser, os, screen_width, screen_height,
  session_start, session_end, total_duration, page_views, created_at, updated_at
) ON analytics_sessions TO anon;

CREATE OR REPLACE FUNCTION update_analytics_sessions_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_analytics_sessions_updated_at ON analytics_sessions;
CREATE TRIGGER update_analytics_sessions_updated_at
  BEFORE UPDATE ON analytics_sessions
  FOR EACH ROW
  EXECUTE FUNCTION update_analytics_sessions_updated_at();

-- Atomic session upsert. A plain select-then-insert-or-update from application
-- code races under concurrent requests for the same session (two first
-- touches both see "no row" and collide on insert; two updates both read the
-- same counter and one increment is lost). INSERT ... ON CONFLICT takes a
-- row-level lock, so the counters below always add onto the live value, not
-- a value read moments earlier.
CREATE OR REPLACE FUNCTION upsert_analytics_session(
  p_session_id text,
  p_action text,
  p_duration_seconds integer,
  p_user_agent text,
  p_referrer text,
  p_device_type text,
  p_browser text,
  p_os text,
  p_screen_width integer,
  p_screen_height integer,
  p_country text,
  p_region text,
  p_city text,
  p_latitude numeric,
  p_longitude numeric,
  p_ip_address inet
) RETURNS void AS $$
BEGIN
  INSERT INTO analytics_sessions (
    session_id, user_agent, referrer, device_type, browser, os,
    screen_width, screen_height, country, region, city, latitude, longitude, ip_address,
    page_views, total_duration, session_end
  ) VALUES (
    p_session_id, p_user_agent, p_referrer, p_device_type, p_browser, p_os,
    p_screen_width, p_screen_height, p_country, p_region, p_city, p_latitude, p_longitude, p_ip_address,
    CASE WHEN p_action = 'pageview' THEN 1 ELSE 0 END,
    CASE WHEN p_action = 'duration' THEN COALESCE(p_duration_seconds, 0) ELSE 0 END,
    CASE WHEN p_action = 'duration' THEN NOW() ELSE NULL END
  )
  ON CONFLICT (session_id) DO UPDATE SET
    page_views     = analytics_sessions.page_views + (CASE WHEN p_action = 'pageview' THEN 1 ELSE 0 END),
    total_duration = analytics_sessions.total_duration + (CASE WHEN p_action = 'duration' THEN COALESCE(p_duration_seconds, 0) ELSE 0 END),
    session_end    = CASE WHEN p_action = 'duration' THEN NOW() ELSE analytics_sessions.session_end END,
    user_agent     = COALESCE(analytics_sessions.user_agent, EXCLUDED.user_agent),
    referrer       = COALESCE(analytics_sessions.referrer, EXCLUDED.referrer),
    device_type    = COALESCE(analytics_sessions.device_type, EXCLUDED.device_type),
    browser        = COALESCE(analytics_sessions.browser, EXCLUDED.browser),
    os             = COALESCE(analytics_sessions.os, EXCLUDED.os),
    screen_width   = COALESCE(analytics_sessions.screen_width, EXCLUDED.screen_width),
    screen_height  = COALESCE(analytics_sessions.screen_height, EXCLUDED.screen_height),
    country        = COALESCE(analytics_sessions.country, EXCLUDED.country),
    region         = COALESCE(analytics_sessions.region, EXCLUDED.region),
    city           = COALESCE(analytics_sessions.city, EXCLUDED.city),
    latitude       = COALESCE(analytics_sessions.latitude, EXCLUDED.latitude),
    longitude      = COALESCE(analytics_sessions.longitude, EXCLUDED.longitude),
    ip_address     = COALESCE(analytics_sessions.ip_address, EXCLUDED.ip_address);
END;
$$ LANGUAGE plpgsql;

GRANT EXECUTE ON FUNCTION upsert_analytics_session TO service_role;

-- Custom events
CREATE TABLE IF NOT EXISTS analytics_custom_events (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  project TEXT NOT NULL,
  session_id TEXT NOT NULL,
  user_id TEXT,
  event_name TEXT NOT NULL,
  event_props JSONB,
  page_path TEXT,
  referrer TEXT,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  utm_content TEXT,
  utm_term TEXT,
  landing_page TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_custom_events_project ON analytics_custom_events(project);
CREATE INDEX IF NOT EXISTS idx_custom_events_name ON analytics_custom_events(event_name);
CREATE INDEX IF NOT EXISTS idx_custom_events_session ON analytics_custom_events(session_id);
CREATE INDEX IF NOT EXISTS idx_custom_events_created_at ON analytics_custom_events(created_at);

ALTER TABLE analytics_custom_events ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON analytics_custom_events TO service_role;

-- Read-only dashboard key: everything except user_id.
DROP POLICY IF EXISTS anon_read_analytics_custom_events ON analytics_custom_events;
CREATE POLICY anon_read_analytics_custom_events ON analytics_custom_events FOR SELECT TO anon USING (true);
GRANT SELECT (
  id, project, session_id, event_name, event_props, page_path, referrer,
  utm_source, utm_medium, utm_campaign, utm_content, utm_term, landing_page, created_at
) ON analytics_custom_events TO anon;

-- Session replay chunks (rrweb events, batched per flush). Opt-in per project.
CREATE TABLE IF NOT EXISTS analytics_replay_chunks (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  project TEXT NOT NULL,
  session_id TEXT NOT NULL,
  page_path TEXT,
  seq INTEGER NOT NULL,
  events JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_replay_chunks_session ON analytics_replay_chunks(session_id, seq);
CREATE INDEX IF NOT EXISTS idx_replay_chunks_project ON analytics_replay_chunks(project, created_at);

ALTER TABLE analytics_replay_chunks ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON analytics_replay_chunks TO service_role;
-- Deliberately no anon policy/grant here — this table holds full rrweb
-- session recordings. The read-only dashboard key never gets access to
-- replay, regardless of deployment mode; only service_role can view it.

-- Heatmap events (normalized click and scroll-depth points). Opt-in per project.
CREATE TABLE IF NOT EXISTS analytics_heatmap_events (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  project TEXT NOT NULL,
  session_id TEXT NOT NULL,
  page_path TEXT NOT NULL,
  event_type TEXT NOT NULL,
  x_pct REAL,
  y_pct REAL,
  viewport_width INTEGER,
  viewport_height INTEGER,
  scroll_depth_pct REAL,
  selector TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_heatmap_project_path ON analytics_heatmap_events(project, page_path);
CREATE INDEX IF NOT EXISTS idx_heatmap_created_at ON analytics_heatmap_events(created_at);

ALTER TABLE analytics_heatmap_events ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON analytics_heatmap_events TO service_role;

-- Read-only dashboard key: no sensitive columns on this table.
DROP POLICY IF EXISTS anon_read_analytics_heatmap_events ON analytics_heatmap_events;
CREATE POLICY anon_read_analytics_heatmap_events ON analytics_heatmap_events FOR SELECT TO anon USING (true);
GRANT SELECT ON analytics_heatmap_events TO anon;

-- Retention (replay is heavy). Run periodically:
--   DELETE FROM analytics_replay_chunks WHERE created_at < NOW() - INTERVAL '30 days';
--   DELETE FROM analytics_heatmap_events WHERE created_at < NOW() - INTERVAL '90 days';

-- Nudge PostgREST to pick up the new tables/grants immediately. Supabase also
-- auto-reloads the schema cache on DDL via its own event trigger, but this
-- closes the race where a reachability check runs before that lands.
NOTIFY pgrst, 'reload schema';

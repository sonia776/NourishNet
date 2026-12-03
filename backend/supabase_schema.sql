-- RE:PLATE Supabase PostgreSQL Schema
-- Run this script once in your Supabase Dashboard -> SQL Editor -> New Query.
-- CamelCase column names are quoted so PostgREST JSON matches the React frontend & FastAPI models.

CREATE TABLE IF NOT EXISTS donations (
  id BIGINT PRIMARY KEY,
  "foodName" TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  category TEXT NOT NULL,
  dietary TEXT DEFAULT 'Vegetarian',
  storage TEXT DEFAULT 'Hot Box / Insulated',
  "donorOrg" TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  location TEXT NOT NULL,
  "cookingTime" TEXT NOT NULL,
  "pickupDeadline" TEXT NOT NULL,
  "photoURL" TEXT NOT NULL,
  status TEXT DEFAULT 'Available',
  "pickupOTP" TEXT NOT NULL,
  "deliveryOTP" TEXT NOT NULL,
  rejected BOOLEAN DEFAULT FALSE,
  "acceptedAt" BIGINT,
  "acceptedBy" TEXT,
  "acceptedByAddress" TEXT DEFAULT '',
  volunteer BOOLEAN DEFAULT FALSE,
  "proofPhoto" TEXT,
  "deliveredAt" BIGINT,
  "aiEstimatedPlates" INTEGER,
  "aiCorrected" BOOLEAN DEFAULT FALSE,
  "aiProvider" TEXT,
  "targetNgo" TEXT DEFAULT '',
  "ngoRequestId" BIGINT,
  "createdAt" BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  uid TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT DEFAULT '',
  city TEXT DEFAULT '',
  role TEXT NOT NULL,
  "roleDetails" JSONB DEFAULT '{}'::jsonb,
  "createdAt" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT INTO settings (key, value)
VALUES ('ngo_capacity', '100')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS notifications (
  id BIGSERIAL PRIMARY KEY,
  "targetRole" TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  "donationId" BIGINT,
  type TEXT DEFAULT 'info',
  "isRead" BOOLEAN DEFAULT FALSE,
  "createdAt" BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS ngo_requests (
  id BIGINT PRIMARY KEY,
  "ngoName" TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  category TEXT DEFAULT 'Cooked Food',
  dietary TEXT DEFAULT 'Vegetarian',
  location TEXT NOT NULL,
  "neededBy" TEXT DEFAULT '',
  "contactPhone" TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  status TEXT DEFAULT 'Open',
  "acceptedByDonor" TEXT,
  "acceptedAt" BIGINT,
  "createdAt" BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_donations_created ON donations ("createdAt" DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_role_created ON notifications ("targetRole", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS idx_ngo_requests_created ON ngo_requests ("createdAt" DESC, id DESC);

-- Keep public anon & authenticated browser clients locked down; FastAPI uses SUPABASE_SERVICE_ROLE_KEY.
ALTER TABLE donations ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE ngo_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;

-- Grant full privileges to service_role (required by newer Supabase projects for REST/PostgREST access)
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;

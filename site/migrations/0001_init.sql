-- First-party visit counting (worker/count.ts). Only totals are kept.
-- hits: page views, visits, referring sites, device types, countries and step counts, per UTC day
CREATE TABLE hits (day TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, kind, key));
-- uniq: one scrambled code per visitor per open period ('d:2026-12-14', 'm:2026-12'), so each is counted once. Once a
-- period closes, its count moves to uniq_totals and its codes are deleted.
CREATE TABLE uniq (period TEXT NOT NULL, h TEXT NOT NULL, PRIMARY KEY (period, h));
CREATE TABLE uniq_totals (period TEXT PRIMARY KEY, n INTEGER NOT NULL);
-- salts: this month's random value for making the codes, deleted when the month ends so old codes can't be recreated
CREATE TABLE salts (month TEXT PRIMARY KEY, salt TEXT NOT NULL);

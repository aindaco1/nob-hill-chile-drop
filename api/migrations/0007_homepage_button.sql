-- Display only. Keep registration, the drawing revision and the saved media choice intact.
ALTER TABLE settings ADD COLUMN hero_cta TEXT NOT NULL DEFAULT 'auto'
  CHECK (hero_cta IN ('auto', 'arrival', 'watch', 'visit'));

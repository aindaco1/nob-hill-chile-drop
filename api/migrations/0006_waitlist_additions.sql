-- Empty until an organizer authorizes additions for a specific prepared drawing.
-- Adding a group here neither changes its verification nor gives it a draw rank.
CREATE TABLE waitlist_additions (
  entry_id TEXT PRIMARY KEY NOT NULL REFERENCES entries(id),
  preview_id TEXT NOT NULL REFERENCES draw_preview(preview_id),
  added_at INTEGER NOT NULL
);

CREATE TRIGGER waitlist_before_commit BEFORE INSERT ON waitlist_additions
WHEN NOT EXISTS (
  SELECT 1 FROM draw_preview p JOIN settings s ON s.id=p.id JOIN entries e ON e.id=NEW.entry_id
  WHERE p.preview_id=NEW.preview_id AND s.registration_open=0 AND p.revision=s.revision
    AND e.deleted_at IS NULL AND e.verified_at IS NULL AND e.created_at<=p.created_at
    AND NOT EXISTS (SELECT 1 FROM drawing)
    AND NOT EXISTS (SELECT 1 FROM json_each(p.results_json) j WHERE json_extract(j.value,'$.entryId')=e.id)
)
BEGIN
  SELECT RAISE(ABORT, 'Waitlist additions require an unranked, unverified group and a current uncommitted preview');
END;

-- Only expose additions alongside the committed results of the matching preview.
-- Ranked results always take precedence.
CREATE VIEW group_results AS
  SELECT entry_id, rank, status, 0 AS waitlist_only FROM results
  UNION ALL
  SELECT w.entry_id, NULL, 'waitlisted', 1
  FROM waitlist_additions w JOIN drawing d ON d.preview_id = w.preview_id
  WHERE NOT EXISTS (SELECT 1 FROM results r WHERE r.entry_id = w.entry_id);

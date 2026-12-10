CREATE INDEX IF NOT EXISTS idx_run_status ON db_run (json_extract(data, '$.status'));
CREATE INDEX IF NOT EXISTS idx_run_landstate ON db_run (json_extract(data, '$.land.state'));
CREATE INDEX IF NOT EXISTS idx_run_originnotify ON db_run (json_extract(data, '$.originnotify'));
CREATE INDEX IF NOT EXISTS idx_dag_status ON db_dag (json_extract(data, '$.status'));

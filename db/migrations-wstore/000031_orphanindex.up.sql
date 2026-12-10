CREATE INDEX IF NOT EXISTS idx_block_orphants ON db_block (json_extract(data, '$.meta."agent:orphants"'));

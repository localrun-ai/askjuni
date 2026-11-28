-- Public policy text, stored once per distinct content. Identical wording is deduplicated by hash,
-- so a publisher that restores earlier wording points back to the same row.
CREATE TABLE policy_documents (
  id           bigserial PRIMARY KEY,
  content_hash text NOT NULL UNIQUE,
  text         text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- The timeline: each time a policy URL was fetched and what it contained then.
CREATE TABLE policy_observations (
  id            bigserial PRIMARY KEY,
  url           text NOT NULL,
  final_url     text NOT NULL,
  document_id   bigint NOT NULL REFERENCES policy_documents(id),
  language      text,
  observed_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX policy_observations_url_idx ON policy_observations (final_url, observed_at DESC);

-- Durable explanations. The key already covers the notice, the policy versions, the language and the analysis version.
CREATE TABLE reports (
  key              text PRIMARY KEY,
  analysis_version text NOT NULL,
  explanation      jsonb NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);

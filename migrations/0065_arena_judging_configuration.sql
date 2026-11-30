CREATE TABLE challenge_judging_config (
  challenge_id TEXT PRIMARY KEY
    REFERENCES challenges(id) ON DELETE CASCADE,

  judging_mode TEXT NOT NULL DEFAULT 'creator_only'
    CHECK (judging_mode IN (
      'creator_only',
      'invited_panel',
      'creator_and_panel',
      'aurum_assigned',
      'hybrid'
    )),

  evaluation_method TEXT NOT NULL DEFAULT 'rubric'
    CHECK (evaluation_method IN (
      'rubric',
      'practical',
      'rubric_and_practical'
    )),

  scoring_method TEXT NOT NULL DEFAULT 'weighted_average'
    CHECK (scoring_method IN (
      'weighted_average',
      'consensus',
      'lead_judge_decision'
    )),

  score_scale INTEGER NOT NULL DEFAULT 100
    CHECK (score_scale IN (10, 100)),

  criteria_json TEXT NOT NULL DEFAULT '[]',

  tie_break_method TEXT NOT NULL DEFAULT 'lead_judge_review'
    CHECK (tie_break_method IN (
      'lead_judge_review',
      'additional_panel_review',
      'creator_review'
    )),

  disclose_judges INTEGER NOT NULL DEFAULT 1
    CHECK (disclose_judges IN (0, 1)),

  disclose_individual_scores INTEGER NOT NULL DEFAULT 0
    CHECK (disclose_individual_scores IN (0, 1)),

  config_locked_at TEXT,

  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_challenge_judging_config_mode
ON challenge_judging_config(judging_mode);

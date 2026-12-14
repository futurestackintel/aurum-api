-- AURUM Arena: separate discovery categories from competition objectives.

ALTER TABLE challenges
ADD COLUMN arena_category TEXT NOT NULL DEFAULT 'other'
CHECK (
  arena_category IN (
    'technology_programming',
    'business_entrepreneurship',
    'design_creativity',
    'gaming',
    'education_knowledge',
    'sports_fitness',
    'social_impact',
    'other'
  )
);

-- Preserve the meaning of existing Charity Brawl challenges.
UPDATE challenges
SET arena_category = 'social_impact'
WHERE challenge_type = 'charity_brawl';

CREATE INDEX IF NOT EXISTS idx_challenges_arena_category
ON challenges(arena_category, status, moderation_status);

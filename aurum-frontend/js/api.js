/* ============================================================
   AURUM — API Module — Registration Root-Cause Fix
   THE BUG: AuthAPI.register passed `false` as the requiresAuth
   argument to apiRequest, meaning it NEVER attached the Clerk
   token. The backend route requires auth. Every single
   registration call has been failing silently (app.html wraps it
   in try{}catch(e){}), meaning Clerk sign-up succeeded but the
   matching row in the `users` table was never created — the exact
   cause of every "user not found" error hit on crews, duels, and
   gold buttons. Fixed: requiresAuth now defaults to true (omitted,
   same as explicitly true) for this call.
============================================================ */

const API_BASE = 'https://aurum-api.futurestack001.workers.dev';

/* --- Token management --- */
const Auth = {
  getToken:   () => localStorage.getItem('aurum_token'),
  setToken:   (token) => localStorage.setItem('aurum_token', token),
  clearToken: () => localStorage.removeItem('aurum_token'),
  isLoggedIn: () => !!localStorage.getItem('aurum_token'),
};

async function getFreshToken() {
try {
if (window.Clerk?.session) {
const token = await window.Clerk.session.getToken();

  if (token) {
    Auth.setToken(token);
    return token;
  }
}

} catch (error) {
console.warn(
'[AURUM Auth] Clerk token refresh unavailable:',
error?.message || 'Session unavailable'
);
}

// Use the stored token only if it is still unexpired.
const cachedToken = Auth.getToken();

if (!cachedToken) {
return null;
}

try {
const parts = cachedToken.split('.');

if (parts.length !== 3) {
  throw new Error('Invalid token format.');
}

const payload = parts[1]
  .replace(/-/g, '+')
  .replace(/_/g, '/');

const decoded = JSON.parse(
  atob(payload.padEnd(
    payload.length + (4 - payload.length % 4) % 4,
    '='
  ))
);

const expiresAt = Number(decoded.exp);

if (
  !Number.isFinite(expiresAt) ||
  expiresAt * 1000 <= Date.now() + 30000
) {
  throw new Error('Stored token has expired.');
}

return cachedToken;

} catch (error) {
Auth.clearToken();

console.warn(
  '[AURUM Auth] Stored token rejected:',
  error.message
);

return null;

}
}
/* --- Core fetch wrapper --- */
async function apiRequest(method, path, body = null, requiresAuth = true, extraHeaders = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (requiresAuth === true) {
    const token = await getFreshToken();
    if (!token) throw new Error('NOT_AUTHENTICATED');
    headers['Authorization'] = `Bearer ${token}`;
  } else if (requiresAuth === 'optional') {
    /* Attach a token if the user happens to be logged in, but
       never throw or block the request if they're not — used by
       endpoints that are publicly viewable but personalize their
       response when a valid session exists (e.g. duels). */
    const token = await getFreshToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
  }

  const options = { method, headers };
  if (body) options.body = JSON.stringify(body);

  try {
    const response = await fetch(`${API_BASE}${path}`, options);
    const data     = await response.json();

    if (!response.ok) {
      throw new Error(data.error || `HTTP ${response.status}`);
    }

    return data;
  } catch (err) {
    if (err.message === 'NOT_AUTHENTICATED') throw err;
    throw new Error(err.message || 'Network error');
  }
}

/* ============================================================
   AUTHENTICATED SOCIAL MEDIA API

   Multipart uploads must not pass through apiRequest(),
   because that helper JSON-serializes its request body.
============================================================ */

const LedgerMediaAPI = {

  upload(file, onProgress) {
    return new Promise(async (resolve, reject) => {

      try {
        const token = await getFreshToken();

        if (!token) {
          throw new Error('NOT_AUTHENTICATED');
        }

        const form = new FormData();

        form.append('file', file, file.name);

        const xhr = new XMLHttpRequest();

        xhr.open(
          'POST',
          `${API_BASE}/api/media/uploads`
        );

        xhr.setRequestHeader(
          'Authorization',
          `Bearer ${token}`
        );

        xhr.upload.addEventListener('progress', event => {
          if (event.lengthComputable && onProgress) {
            onProgress(
              Math.round(
                (event.loaded / event.total) * 100
              )
            );
          }
        });

        xhr.onload = () => {
          let data = {};

          try {
            data = JSON.parse(xhr.responseText || '{}');
          } catch (_) {}

          if (xhr.status < 200 || xhr.status >= 300) {
            reject(
              new Error(
                data.error || 'Media upload failed.'
              )
            );

            return;
          }

          resolve(data);
        };

        xhr.onerror = () => {
          reject(new Error('Network error during media upload.'));
        };

        xhr.onabort = () => {
          reject(new Error('Media upload was cancelled.'));
        };

        // Do not manually set Content-Type.
        // The browser must generate the multipart boundary.
        xhr.send(form);

      } catch (error) {
        reject(error);
      }

    });
  },

  async remove(assetId) {
    return apiRequest(
      'DELETE',
      `/api/media/${encodeURIComponent(assetId)}`
    );
  },

    async fetchMedia(mediaUrl) {
  const token = await getFreshToken();

  if (!token) {
    throw new Error('NOT_AUTHENTICATED');
  }

  let mediaEndpoint;

  try {
    const apiOrigin = new URL(API_BASE).origin;

    mediaEndpoint = new URL(mediaUrl, API_BASE);

    if (
      mediaEndpoint.origin !== apiOrigin ||
      !/^\/api\/media\/[A-Za-z0-9-]+$/.test(
        mediaEndpoint.pathname
      )
    ) {
      throw new Error('Invalid media endpoint.');
    }

  } catch (_) {
    throw new Error('Invalid media attachment URL.');
  }

  const response = await fetch(
    mediaEndpoint.href,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  );

    if (!response.ok) {
    const responseText = await response.text();

    let detail = '';

    try {
      const responseData = JSON.parse(responseText);
      detail =
        responseData.error ||
        responseData.message ||
        responseData.detail ||
        '';
    } catch (_) {
      detail = responseText;
    }

    detail = String(detail || '').trim().slice(0, 250);

    throw new Error(
      `HTTP ${response.status}` +
      (detail ? `: ${detail}` : '')
    );
	}

  return {
    blob: await response.blob(),
    contentType: response.headers.get('Content-Type') || '',
  };
},
};

/* ============================================================
   API METHODS
============================================================ */

/* --- Auth ---
   FIX: register now requires auth (was `false`, the root cause
   of the entire registration gap). At the moment register() is
   called, Clerk sign-up has already completed and a session
   token is available, so requiring auth here is correct and safe.
*/
const AuthAPI = {
  register: (data) => apiRequest('POST', '/api/auth/register', data, true),
  me:       ()     => apiRequest('GET',  '/api/auth/me'),
  acceptLegal: (data) =>
    apiRequest('POST', '/api/auth/legal-acceptance', data, true),
};

const OrganizationAPI = {
  apply: (data) =>
    apiRequest('POST', '/api/organizations/apply', data),

  getStatus: () =>
    apiRequest('GET', '/api/organizations/status'),
};
/* --- Leaderboard --- */
const LeaderboardAPI = {
  getPublic: ()     => apiRequest('GET', '/leaderboard/public', null, false),
  getFull:   (type) => apiRequest('GET', `/leaderboard?type=${type}`),
};

/* --- Hybrid Skill Rankings --- */
const SkillRankingAPI = {
  getSkills: () =>
    apiRequest('GET', '/api/arena/skills', null, false),

  getRankings: (skill, limit = 50, offset = 0) =>
    apiRequest(
      'GET',
      `/api/arena/skills/rankings?skill=${encodeURIComponent(skill)}&limit=${limit}&offset=${offset}`,
      null,
      false
    ),

  submitEvidence: (data) =>
    apiRequest('POST', '/api/arena/skills/evidence', data),
};

/* --- Public platform stats --- */
const StatsAPI = {
  get: () => apiRequest('GET', '/api/stats/public', null, false),
};

/* --- Posts / Ledger ---
     offset-based pagination — getFeed(offset)
     tipPost removed — use TipsAPI.send()
*/
const LedgerAPI = {
  getFeed:    (offset = 0, mode = 'all') => apiRequest('GET',  `/api/posts?limit=20&offset=${offset}&mode=${encodeURIComponent(mode)}`),
   getActivities: (cursor = null, limit = 20) => {
    let path = `/api/ledger/activities?limit=${limit}`;

    if (cursor?.occurred_at && cursor?.id) {
      path +=
        `&before=${encodeURIComponent(cursor.occurred_at)}` +
        `&before_id=${encodeURIComponent(cursor.id)}`;
    }

    return apiRequest('GET', path, null, 'optional');
  },
	  getActivity: (activityId) =>
    apiRequest(
      'GET',
      `/api/ledger/activities/${encodeURIComponent(activityId)}`,
      null,
      'optional'
    ),
  getPost:    (postId) => apiRequest('GET', `/api/posts/${encodeURIComponent(postId)}`, null, 'optional'),
  createPost: (data)       => apiRequest('POST', '/api/posts', data),
  createSocialPost: (data) => apiRequest('POST', '/api/posts/social', data),
  flagPost:   (postId, data) => apiRequest('POST', `/api/posts/${postId}/flag`, data),
  appeal:     (postId, data) => apiRequest('POST', `/api/posts/${postId}/appeal`, data),
  cheer:      (postId)       => apiRequest('POST', `/api/posts/${postId}/cheer`),
  deletePost: (postId)       => apiRequest('DELETE', `/api/posts/${postId}`),
};

/* --- Challenges / Arena ---
     fundChallenge / verifyChallenge / payoutChallenge removed.
     Entry = POST /api/challenges/:id/join  (joinChallenge)
     getChallenges takes an optional status filter.
*/
const ArenaAPI = {
      getChallenges: (
    limit = 20,
    offset = 0,
    status,
    type,
    skill,
    format,
    category
  ) => {
    let path = `/api/challenges?limit=${limit}&offset=${offset}`;

    if (status) path += `&status=${encodeURIComponent(status)}`;
    if (type) path += `&type=${encodeURIComponent(type)}`;
    if (skill) path += `&skill=${encodeURIComponent(skill)}`;
    if (format) path += `&format=${encodeURIComponent(format)}`;
	      if (category) {
      path += `&category=${encodeURIComponent(category)}`;
		  }

    return apiRequest('GET', path, null, false);
  },
  getChallenge:    (id) =>
    apiRequest('GET', `/api/challenges/${id}`, null, false),

	getSupportedCurrencies: () =>
  apiRequest('GET', '/api/arena/currencies', null, false),

  getMyRecognition: () =>
    apiRequest('GET', '/api/arena/recognition/me'),
	
	getMyHistory: (limit = 50, offset = 0) =>
  apiRequest(
    'GET',
    `/api/arena/history/me?limit=${limit}&offset=${offset}`
  ),

	  getMyActivities: () =>
    apiRequest(
      'GET',
      '/api/arena/activities/me'
    ),

  createChallenge: (data) =>
    apiRequest('POST', '/api/challenges', data),

 updateChallenge: (id, data) =>
    apiRequest('PATCH', `/api/challenges/${encodeURIComponent(id)}`, data),

  cancelChallenge: (id) =>
    apiRequest('POST', `/api/challenges/${encodeURIComponent(id)}/cancel`),

	createSponsorshipProposal: (id, data) =>
  apiRequest(
    'POST',
    `/api/challenges/${encodeURIComponent(id)}/sponsorships`,
    data
  ),

acceptSponsorshipProposal: (challengeId, sponsorshipId) =>
  apiRequest(
    'POST',
    `/api/challenges/${encodeURIComponent(challengeId)}/sponsorships/${encodeURIComponent(sponsorshipId)}/accept`
  ),

contributeToSponsorship: (challengeId, sponsorshipId, data) =>
  apiRequest(
    'POST',
    `/api/challenges/${encodeURIComponent(challengeId)}/sponsorships/${encodeURIComponent(sponsorshipId)}/contribute`,
    data,
    true,
    { 'Idempotency-Key': crypto.randomUUID() }
  ),

extendFundingDeadline: (id, data) =>
  apiRequest(
    'POST',
    `/api/challenges/${encodeURIComponent(id)}/funding/deadline`,
    data
  ),

openChallengeForParticipation: (id, data) =>
  apiRequest(
    'POST',
    `/api/challenges/${encodeURIComponent(id)}/funding/open`,
    data
  ),

    joinChallenge: (id) =>
    apiRequest(
      'POST',
      `/api/challenges/${encodeURIComponent(id)}/join`,
      null,
      true,
      {
        'Idempotency-Key': crypto.randomUUID(),
      }
    ),

  submitProof:     (id, data) =>
    apiRequest('POST', `/api/challenges/${id}/proof`, data),

  getChallengeSubmissions: (id) =>
    apiRequest(
      'GET',
      `/api/challenges/${encodeURIComponent(id)}/submissions`
    ),

	
  getJudgingConfig: (id) =>
    apiRequest(
      'GET',
      `/api/challenges/${encodeURIComponent(id)}/judging-config`
    ),

	  saveJudgingConfig: (id, data) =>
    apiRequest(
      'PUT',
      `/api/challenges/${encodeURIComponent(id)}/judging-config`,
      data
    ),

  getChallengeJudges: (id) =>
    apiRequest(
      'GET',
      `/api/challenges/${encodeURIComponent(id)}/judges`
    ),

  inviteChallengeJudge: (id, data) =>
    apiRequest(
      'POST',
      `/api/challenges/${encodeURIComponent(id)}/judges`,
      data
    ),

  revokeChallengeJudge: (challengeId, judgeId) =>
    apiRequest(
      'DELETE',
      `/api/challenges/${encodeURIComponent(challengeId)}/judges/${encodeURIComponent(judgeId)}`
    ),

  getJudgingWorkspace: (id) =>
    apiRequest(
      'GET',
      `/api/challenges/${encodeURIComponent(id)}/judging-workspace`
    ),

  openJudgingWorkspace: (id) =>
    apiRequest(
      'POST',
      `/api/challenges/${encodeURIComponent(id)}/judging-workspace`
    ),

  submitJudgeScore: (challengeId, entryId, data) =>
    apiRequest(
      'POST',
      `/api/challenges/${encodeURIComponent(challengeId)}/judging-workspace/entries/${encodeURIComponent(entryId)}/score`,
      data
    ),

  lockJudgeScores: (id) =>
    apiRequest(
      'POST',
      `/api/challenges/${encodeURIComponent(id)}/judging-workspace/lock-scores`
    ),

	  submitJudgingTieBreakVote: (id, entryId) =>
    apiRequest(
      'POST',
      `/api/challenges/${encodeURIComponent(id)}/judging-results/tie-break`,
      { entry_id: entryId }
    ),

	  submitJudgingConsensus: (id, entryId, proposedScore) =>
    apiRequest(
      'POST',
      `/api/challenges/${encodeURIComponent(id)}/judging-results/consensus`,
      {
        entry_id: entryId,
        proposed_score: Number(proposedScore),
      }
    ),

  getJudgingResults: (id) =>
    apiRequest(
      'GET',
      `/api/challenges/${encodeURIComponent(id)}/judging-results`
    ),

  approveJudgingResults: (id) =>
    apiRequest(
      'POST',
      `/api/challenges/${encodeURIComponent(id)}/judging-results/approve`
    ),

	  submitJudgingCorrection: (id, data) =>
    apiRequest(
      'POST',
      `/api/challenges/${encodeURIComponent(id)}/judging-corrections`,
      data
    ),

  declareJudgeConflict: (id, data) =>
    apiRequest(
      'POST',
      `/api/challenges/${encodeURIComponent(id)}/judging-workspace/conflict`,
      data
    ),

  getJudgeDiscussion: (id) =>
    apiRequest(
      'GET',
      `/api/challenges/${encodeURIComponent(id)}/judging-workspace/discussion`
    ),

  postJudgeDiscussion: (id, message) =>
    apiRequest(
      'POST',
      `/api/challenges/${encodeURIComponent(id)}/judging-workspace/discussion`,
      { message }
    ),

	
  giveGoldButton:  (id) =>
    apiRequest('POST', `/api/challenges/${id}/gold`),

  boostChallenge:  (id, data) =>
    apiRequest('POST', `/api/challenges/${id}/boost`, data),

	  getSponsorMedia: (challengeId) =>
    apiRequest(
      'GET',
      `/api/challenges/${encodeURIComponent(challengeId)}/sponsor-media`,
      null,
      'optional'
    ),

  uploadSponsorMedia: async (challengeId, sponsorshipId, file) => {
    const token = await getFreshToken();

    if (!token) throw new Error('NOT_AUTHENTICATED');

    const form = new FormData();
    form.append('sponsorship_id', sponsorshipId);
    form.append('file', file);

    const response = await fetch(
      `${API_BASE}/api/challenges/${encodeURIComponent(challengeId)}/sponsor-media`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: form,
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Sponsor upload failed');
    }

    return data;
  },

  moderateSponsorMedia: (challengeId, assetId, data) =>
    apiRequest(
      'PATCH',
      `/api/challenges/${encodeURIComponent(challengeId)}/sponsor-media/${encodeURIComponent(assetId)}`,
      data
    ),

  removeSponsorMedia: (challengeId, assetId) =>
    apiRequest(
      'DELETE',
      `/api/challenges/${encodeURIComponent(challengeId)}/sponsor-media/${encodeURIComponent(assetId)}`
    ),

    trackSponsorImpression: (assetId, impressionId) =>
    apiRequest(
      'POST',
      `/api/arena/sponsor-media/${encodeURIComponent(assetId)}/impression`,
      {},
      'optional',
      {
        'X-Aurum-Impression-ID': impressionId,
      }
    ),

	  trackSponsorDisplay: (assetId, displayEventId, durationMs) =>
    apiRequest(
      'POST',
      `/api/arena/sponsor-media/${encodeURIComponent(assetId)}/display-duration`,
      { duration_ms: durationMs },
      'optional',
      {
        'X-Aurum-Display-ID': displayEventId,
      }
    ),

  getSponsorMediaUrl: (assetId) =>
    `${API_BASE}/api/arena/sponsor-media/${encodeURIComponent(assetId)}`,
};

/* --- Duels --- */
const DuelAPI = {
getDuels:    (limit = 20, offset = 0) =>
    apiRequest('GET', `/api/duels?limit=${limit}&offset=${offset}`, null, 'optional'),
	
  getDuel:     (id) =>
    apiRequest('GET', `/api/duels/${id}`, null, false),

  createDuel:  (data) =>
    apiRequest('POST', '/api/duels', data),

  acceptDuel:  (id) =>
    apiRequest('POST', `/api/duels/${id}/accept`),

  declineDuel: (id) =>
    apiRequest('POST', `/api/duels/${id}/decline`),

  submitProof: (id, data) =>
    apiRequest('POST', `/api/duels/${id}/proof`, data),

  announce:    (id) =>
    apiRequest('POST', `/api/duels/${id}/announce`),

  watch:       (id) =>
    apiRequest('POST', `/api/duels/${id}/notify`),

  tip:         (id, participantId, data) =>
    apiRequest('POST', `/api/duels/${id}/tip/${participantId}`, data),

    vote:        (id, participantId) =>
    apiRequest('POST', `/api/duels/${id}/vote/${participantId}`),

  submitScore: (id, score) =>
    apiRequest('POST', `/api/duels/${id}/score`, { score }),

  report:      (id, reason) =>
    apiRequest('POST', `/api/duels/${id}/report`, { reason }),
};


/* --- AURUM Live Sessions --- */
const LiveAPI = {
	  getLiveNow: () =>
    apiRequest(
      'GET',
      '/api/arena/live-now'
    ),
	
  getForContext: (contextType, contextId) =>
    apiRequest(
      'GET',
      `/api/arena/live-sessions?context_type=${encodeURIComponent(contextType)}&context_id=${encodeURIComponent(contextId)}`
    ),

  create: (contextType, contextId) =>
    apiRequest(
      'POST',
      '/api/arena/live-sessions',
      {
        context_type: contextType,
        context_id: contextId,
      }
    ),

  get: (sessionId) =>
    apiRequest(
      'GET',
      `/api/arena/live-sessions/${encodeURIComponent(sessionId)}`
    ),

	  getParticipants: (sessionId) =>
    apiRequest(
      'GET',
      `/api/arena/live-sessions/${encodeURIComponent(sessionId)}/participants`
    ),

  inviteParticipant: (sessionId, username) =>
    apiRequest(
      'POST',
      `/api/arena/live-sessions/${encodeURIComponent(sessionId)}/participants/invite`,
      { username }
    ),

  respondToInvitation: (sessionId, action) =>
    apiRequest(
      'POST',
      `/api/arena/live-sessions/${encodeURIComponent(sessionId)}/participants/respond`,
      { action }
    ),

  removeParticipant: (sessionId, participantId) =>
    apiRequest(
      'POST',
      `/api/arena/live-sessions/${encodeURIComponent(sessionId)}/participants/${encodeURIComponent(participantId)}/remove`
    ),

	  leaveParticipant: (sessionId) =>
    apiRequest(
      'POST',
      `/api/arena/live-sessions/${encodeURIComponent(sessionId)}/participants/leave`
    ),

  closeSubscription: (sessionId, connectionId) =>
    apiRequest(
      'POST',
      `/api/arena/live-sessions/${encodeURIComponent(sessionId)}/participants/subscriptions/${encodeURIComponent(connectionId)}/close`
    ),

	  publishParticipant: (sessionId, sessionDescription, tracks) =>
    apiRequest(
      'POST',
      `/api/arena/live-sessions/${encodeURIComponent(sessionId)}/participants/publish`,
      {
        session_description: sessionDescription,
        tracks,
      }
    ),

	  subscribe: (sessionId) =>
    apiRequest(
      'POST',
      `/api/arena/live-sessions/${encodeURIComponent(sessionId)}/participants/subscribe`
    ),

  answerSubscription: (
    sessionId,
    connectionId,
    sessionDescription
  ) =>
    apiRequest(
      'POST',
      `/api/arena/live-sessions/${encodeURIComponent(sessionId)}/participants/subscriptions/${encodeURIComponent(connectionId)}/answer`,
      {
        session_description: sessionDescription,
      }
    ),

  start: (sessionId) =>
    apiRequest(
      'POST',
      `/api/arena/live-sessions/${encodeURIComponent(sessionId)}/start`
    ),

  end: (sessionId) =>
    apiRequest(
      'POST',
      `/api/arena/live-sessions/${encodeURIComponent(sessionId)}/end`
    ),

	  startSponsorBreak: (sessionId, data) =>
    apiRequest(
      'POST',
      `/api/arena/live-sessions/${encodeURIComponent(sessionId)}/sponsor-break/start`,
      data
    ),

  endSponsorBreak: (sessionId) =>
    apiRequest(
      'POST',
      `/api/arena/live-sessions/${encodeURIComponent(sessionId)}/sponsor-break/end`
    ),

	  getSponsorBreak: (sessionId) =>
    apiRequest(
      'GET',
      `/api/arena/live-sessions/${encodeURIComponent(sessionId)}/sponsor-break`
    ),

  cancel: (sessionId) =>
    apiRequest(
      'POST',
      `/api/arena/live-sessions/${encodeURIComponent(sessionId)}/cancel`
    ),
};

/* --- Tips --- */
const TipsAPI = {
  send: (data) => apiRequest('POST', '/api/tips', data, true, {
    'Idempotency-Key': crypto.randomUUID(),
  }),
};

/* --- Admin --- */
const AdminAPI = {
  checkStatus: () =>
    apiRequest('GET', '/api/admin/check'),

	  /* Marketer administration */
  getMarketerApplications: (status = 'pending') =>
    apiRequest(
      'GET',
      `/api/admin/marketers/applications?status=${encodeURIComponent(status)}`
    ),

  reviewMarketerApplication: (id, decision, reviewNote = '') =>
    apiRequest(
      'POST',
      `/api/admin/marketers/applications/${encodeURIComponent(id)}/${decision}`,
      { review_note: reviewNote }
    ),

  getMarketerSettings: () =>
    apiRequest('GET', '/api/admin/marketers/settings'),

  updateMarketerSettings: (currencyCode, data) =>
    apiRequest(
      'PUT',
      `/api/admin/marketers/settings/${encodeURIComponent(currencyCode)}`,
      data
    ),

  getMarketerPayouts: (status = 'requested') =>
    apiRequest(
      'GET',
      `/api/admin/marketers/payouts?status=${encodeURIComponent(status)}`
    ),

  updateMarketerPayout: (id, action, data = {}) =>
    apiRequest(
      'POST',
      `/api/admin/marketers/payouts/${encodeURIComponent(id)}/${action}`,
      data
    ),

	  getSkillEvidence: (status = 'pending', limit = 50, offset = 0) =>
    apiRequest(
      'GET',
      `/api/admin/skill-evidence?status=${encodeURIComponent(status)}&limit=${limit}&offset=${offset}`
    ),

  reviewSkillEvidence: (id, decision, reviewNote = '') =>
    apiRequest(
      'POST',
      `/api/admin/skill-evidence/${encodeURIComponent(id)}/review`,
      {
        decision,
        review_note: reviewNote,
      }
    ),

	  /* Organization verification */
  getOrganizationApplications: () =>
    apiRequest('GET', '/api/admin/organizations'),

  approveOrganization: (id) =>
    apiRequest(
      'POST',
      `/api/admin/organizations/${encodeURIComponent(id)}/approve`,
      {}
    ),

  rejectOrganization: (id, reviewNote) =>
    apiRequest(
      'POST',
      `/api/admin/organizations/${encodeURIComponent(id)}/reject`,
      { review_note: reviewNote }
    ),

	  /* Organization achievements */
  getOrganizationAchievements: () =>
    apiRequest(
      'GET',
      '/api/admin/organization-achievements'
    ),

  awardOrganizationAchievement: (organizationId, data) =>
    apiRequest(
      'POST',
      `/api/admin/organizations/${encodeURIComponent(organizationId)}/achievements`,
      data
    ),

  revokeOrganizationAchievement: (
    organizationId,
    achievementId,
    reason
  ) =>
    apiRequest(
      'POST',
      `/api/admin/organizations/${encodeURIComponent(organizationId)}/achievements/${encodeURIComponent(achievementId)}/revoke`,
      { reason }
    ),
	
  /* Disputed posts + appeals */
  getDisputes: () =>
    apiRequest('GET', '/api/admin/disputes'),

  getJudgingCorrections: (status = 'pending') =>
    apiRequest(
      'GET',
      `/api/admin/judging-corrections?status=${encodeURIComponent(status)}`
    ),

  reviewJudgingCorrection: (id, decision, reviewReason) =>
    apiRequest(
      'POST',
      `/api/admin/judging-corrections/${encodeURIComponent(id)}/review`,
      {
        decision,
        review_reason: reviewReason,
      }
    ),
	
  verifyPost: (postId) =>
    apiRequest('POST', `/api/admin/disputes/${postId}/verify`),

  slashPost: (postId, reason) =>
    apiRequest('POST', `/api/admin/disputes/${postId}/slash`, { reason }),

  decideAppeal: (postId, decision) =>
    apiRequest('POST', `/api/admin/disputes/${postId}/appeal-decision`, { decision }),

  /* Moderation flags */
  getFlags: () =>
    apiRequest('GET', '/api/admin/flags'),

  resolveFlag: (flagId, decision, actionTaken) =>
    apiRequest('POST', `/api/admin/flags/${flagId}/resolve`, { decision, action_taken: actionTaken }),

  /* Badge requests */
  getBadgeRequests: () =>
    apiRequest('GET', '/api/admin/badge-requests'),

  approveBadgeRequest: (id) =>
    apiRequest('POST', `/api/admin/badge-requests/${id}/approve`),

  rejectBadgeRequest: (id, reason) =>
    apiRequest('POST', `/api/admin/badge-requests/${id}/reject`, { reason }),

  /* Challenge entries + resolution */
  getUnscoredEntries: () =>
    apiRequest('GET', '/api/admin/challenge-entries/unscored'),

  scoreEntry: (challengeId, userId, score) =>
    apiRequest('POST', `/api/challenges/${challengeId}/score/${userId}`, { score }),

  getResolvableChallenges: () =>
    apiRequest('GET', '/api/admin/challenges/resolvable'),

  resolveChallenge: (challengeId) =>
    apiRequest('POST', `/api/challenges/${challengeId}/resolve`),
};

/* --- Comments --- */
const CommentsAPI = {
  getForPost: (postId) =>
    apiRequest('GET', `/api/posts/${postId}/comments`, null, 'optional'),

  create: (postId, data) =>
    apiRequest('POST', `/api/posts/${postId}/comments`, data),

  remove: (commentId) =>
    apiRequest('DELETE', `/api/comments/${commentId}`),
};

/* --- Notifications --- */
const NotificationsAPI = {
  getAll: (limit = 30, offset = 0, filters = {}) => {
    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
    });

    if (filters.status) params.set('status', filters.status);
	if (filters.type) params.set('type', filters.type);
	if (filters.category) params.set('category', filters.category);

    return apiRequest(
      'GET',
      `/api/notifications?${params.toString()}`
    );
  },

  getUnreadCount: (type = null) => {
    const params = new URLSearchParams();

    if (type) params.set('type', type);

    const query = params.toString();

    return apiRequest(
      'GET',
      `/api/notifications/unread-count${query ? `?${query}` : ''}`
    );
  },

  getPreferences: () =>
    apiRequest('GET', '/api/users/me/notifications'),

  getCategories: () =>
    apiRequest('GET', '/api/notifications/categories'),

  markRead: (id) =>
    apiRequest('PATCH', `/api/notifications/${encodeURIComponent(id)}/read`),

  markAllRead: () =>
    apiRequest('PATCH', '/api/notifications/read-all'),

	  getPushSettings: () =>
    apiRequest('GET', '/api/notifications/push'),

  updatePushPreferences: (data) =>
    apiRequest(
      'PATCH',
      '/api/notifications/push/preferences',
      data
    ),

  savePushSubscription: (data) =>
    apiRequest(
      'POST',
      '/api/notifications/push/subscriptions',
      data
    ),

  removePushSubscription: (data) =>
    apiRequest(
      'DELETE',
      '/api/notifications/push/subscriptions',
      data
    ),
};

/* --- Subscriptions --- */
const SubAPI = {
  upgrade: (data) => apiRequest('POST', '/api/subscriptions/upgrade', data),
  verify:  (data) => apiRequest('POST', '/api/subscriptions/verify', data),
};

/* --- Profile --- */
const ProfileAPI = {
	  getMyCredentials: () =>
    apiRequest('GET', '/api/credentials/me'),

  submitCredential: (data) =>
    apiRequest('POST', '/api/credentials', data),

  addCredentialEvidence: (id, data) =>
    apiRequest(
      'POST',
      `/api/credentials/${encodeURIComponent(id)}/evidence`,
      data
    ),

  updateCredentialVisibility: (id, visibility) =>
    apiRequest(
      'PATCH',
      `/api/credentials/${encodeURIComponent(id)}/visibility`,
      { visibility }
    ),

    getMyAchievements: () =>
    apiRequest('GET', '/api/achievements/me'),

  updateAchievementVisibility: (id, visibility) =>
    apiRequest(
      'PATCH',
      `/api/achievements/${encodeURIComponent(id)}/visibility`,
      { visibility }
    ),
	
  getPassportCredentials: (username) =>
    apiRequest(
      'GET',
      `/api/passport/${encodeURIComponent(username)}/credentials`,
      null,
      'optional'
    ),

  getPassportAchievements: (username) =>
    apiRequest(
      'GET',
      `/api/passport/${encodeURIComponent(username)}/achievements`,
      null,
      'optional'
    ),

  getPassportReputation: (username) =>
    apiRequest(
      'GET',
      `/api/passport/${encodeURIComponent(username)}/reputation`,
      null,
      'optional'
    ),
	
  getPassport: (username) =>
    apiRequest(
      'GET',
      `/api/passport/${encodeURIComponent(username)}`,
      null,
      'optional'
    ),

  getProfile: (username) =>
    apiRequest(
      'GET',
      `/api/profiles/${encodeURIComponent(username)}`,
      null,
      'optional'
    ),

  getMyProfile: () =>
    apiRequest('GET', '/api/users/me/profile'),

  updateProfile: (data) =>
    apiRequest('PATCH', '/api/users/me/profile', data),

  getPublicPosts: (username) =>
    apiRequest(
      'GET',
      `/api/profiles/${encodeURIComponent(username)}/posts`,
      null,
      'optional'
    ),

  getRelationship: (username) =>
    apiRequest(
      'GET',
      `/api/profiles/${encodeURIComponent(username)}/relationship`,
      null,
      'optional'
    ),

  listRelationships: (username, kind, limit = 20, offset = 0) =>
    apiRequest(
      'GET',
      `/api/profiles/${encodeURIComponent(username)}/${kind}?limit=${limit}&offset=${offset}`,
      null,
      'optional'
    ),

  follow: (username) =>
    apiRequest('POST', `/api/users/${encodeURIComponent(username)}/follow`),

  unfollow: (username) =>
    apiRequest('POST', `/api/users/${encodeURIComponent(username)}/unfollow`),

  saveProject: (data, id = null) =>
    apiRequest(
      id ? 'PATCH' : 'POST',
      id
        ? `/api/users/me/portfolio/${encodeURIComponent(id)}`
        : '/api/users/me/portfolio',
      data
    ),

  deleteProject: (id) =>
    apiRequest(
      'DELETE',
      `/api/users/me/portfolio/${encodeURIComponent(id)}`
    ),

  uploadMedia(file, purpose, onProgress) {
    return new Promise(async (resolve, reject) => {
      try {
        const token = await getFreshToken();

        if (!token) throw new Error('NOT_AUTHENTICATED');

        const form = new FormData();
        form.append('file', file, file.name);
        form.append('purpose', purpose);

        const xhr = new XMLHttpRequest();

        xhr.open('POST', `${API_BASE}/api/profile/media`);
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);

        xhr.upload.addEventListener('progress', event => {
          if (event.lengthComputable && onProgress) {
            onProgress(Math.round((event.loaded / event.total) * 100));
          }
        });

        xhr.onload = () => {
          let data = {};

          try {
            data = JSON.parse(xhr.responseText || '{}');
          } catch {}

          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(data);
          } else {
            reject(new Error(data.error || 'Image upload failed.'));
          }
        };

        xhr.onerror = () => reject(new Error('Network error during image upload.'));

        xhr.send(form);
      } catch (error) {
        reject(error);
      }
    });
  },

	  async loadMediaURL(mediaUrl) {
    const token = await getFreshToken();

    if (!token) {
      throw new Error('NOT_AUTHENTICATED');
    }

    let endpoint;

    try {
      endpoint = new URL(mediaUrl, API_BASE);

      if (
        endpoint.origin !== new URL(API_BASE).origin ||
        !/^\/api\/profile\/media\/[A-Za-z0-9-]+$/.test(
          endpoint.pathname
        )
      ) {
        throw new Error('Invalid image URL.');
      }
    } catch {
      throw new Error('Invalid profile image URL.');
    }

    const response = await fetch(endpoint.href, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      throw new Error(
        `Profile image could not be loaded (HTTP ${response.status}).`
      );
    }

    const blob = await response.blob();

    if (!blob.type.startsWith('image/')) {
      throw new Error('The returned file is not an image.');
    }

    return URL.createObjectURL(blob);
  },

  deleteMedia: (id) =>
    apiRequest(
      'DELETE',
      `/api/profile/media/${encodeURIComponent(id)}`
    ),
};

/* --- Badges --- */
const BadgeAPI = {
  getMine: () => apiRequest('GET', '/api/badges/me'),
};

/* --- Settings --- */
const SettingsAPI = {
  updateProfile: (data) =>
    apiRequest('PATCH', '/api/users/me', data),

 getNotifications: () =>
    apiRequest('GET', '/api/users/me/notifications'),

  updateNotifications: (data) =>
    apiRequest('PATCH', '/api/users/me/notifications', data),

  updateBankAccount: (data) =>
    apiRequest('POST', '/api/wallet/bank-details', data),

  deleteAccount: () =>
    apiRequest('POST', '/api/users/me/delete'),
};

/* --- Wallet --- */
const WalletAPI = {
  deposit: (data) =>
    apiRequest('POST', '/api/wallet/deposit', data, true, {
      'Idempotency-Key': crypto.randomUUID(),
    }),

  confirmDeposit: (data) =>
    apiRequest('POST', '/api/wallet/deposit/confirm', data),

  getBalance: () =>
    apiRequest('GET', '/api/wallet/balance'),

  getAccount: () =>
    apiRequest('GET', '/api/wallet/account'),

  withdraw: (data) =>
    apiRequest('POST', '/api/wallet/withdraw', data, true, {
      'Idempotency-Key': crypto.randomUUID(),
    }),

  setCurrency: (data) =>
    apiRequest('POST', '/api/wallet/currency', data),

  getTransactions: (page = 0, currency = '') => {
    const params = new URLSearchParams({
      limit: '20',
      offset: String(page * 20),
    });

    if (currency) params.set('currency', currency);

    return apiRequest(
      'GET',
      `/api/wallet/transactions?${params.toString()}`
    );
  },

    getBankDetails: (currency = 'NGN') =>
    apiRequest(
      'GET',
      `/api/wallet/bank-details?currency=${encodeURIComponent(currency)}`
    ),

  saveBankDetails: (data) =>
    apiRequest('POST', '/api/wallet/bank-details', data),
};

/* --- Marketer Programme --- */
const MarketerAPI = {
  dashboard: () =>
    apiRequest('GET', '/api/marketer/dashboard'),

  apply: (data) =>
    apiRequest('POST', '/api/marketer/apply', data),

  requestPayout: (currencyCode) =>
    apiRequest('POST', '/api/marketer/payouts/request', {
      currency_code: currencyCode,
    }),
};

/* --- Founding Member --- */
const FoundingAPI = {
  join: () => apiRequest('POST', '/api/founding/join'),
  stats: () => apiRequest('GET', '/api/founding/stats', null, false),
};

/* --- Crews --- */
const CrewAPI = {
  getCrews: (limit = 20, offset = 0) =>
    apiRequest('GET', `/api/crews?limit=${limit}&offset=${offset}`, null, 'optional'),
  getCrew: (id) =>
    apiRequest('GET', `/api/crews/${id}`),

	  getPublicProfile: (crewId) =>
    apiRequest(
      'GET',
      `/api/crews/${crewId}/public-profile`,
      null,
      'optional'
    ),

	  getSharePreview: (crewId) =>
    apiRequest(
      'GET',
      `/api/crews/${encodeURIComponent(crewId)}/share-preview`,
      null,
      false
    ),

	  async uploadBranding(crewId, file, purpose) {
    const token = await getFreshToken();

    if (!token) {
      throw new Error('Please sign in again.');
    }

    const form = new FormData();
    form.append('file', file, file.name);
    form.append('purpose', purpose);

    const response = await fetch(
      `${API_BASE}/api/crews/${encodeURIComponent(crewId)}/branding`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`
        },
        body: form
      }
    );

    let result = {};

    try {
      result = await response.json();
    } catch {}

    if (!response.ok) {
      throw new Error(
        result.error || 'Unable to upload Crew image.'
      );
    }

    return result;
  },

  updateProfessionalProfile: (crewId, data) =>
    apiRequest(
      'PUT',
      `/api/crews/${crewId}/public-profile`,
      data
    ),

  addPortfolioProject: (crewId, data) =>
    apiRequest(
      'POST',
      `/api/crews/${crewId}/portfolio`,
      data
    ),

  updatePortfolioProject: (projectId, data) =>
    apiRequest(
      'PATCH',
      `/api/crew-portfolio-projects/${projectId}`,
      data
    ),

  deletePortfolioProject: (projectId) =>
    apiRequest(
      'DELETE',
      `/api/crew-portfolio-projects/${projectId}`
    ),
	
  createCrew: (data) =>
    apiRequest('POST', '/api/crews', data),

 joinCrew: (id) =>
    apiRequest('POST', `/api/crews/${id}/join`),

  joinCrewByCode: (inviteCode) =>
    apiRequest('POST', '/api/crews/join-by-code', { invite_code: inviteCode }),

    startBattle: (id, data) =>
    apiRequest('POST', `/api/crews/${id}/battle`, data),

    getActiveBattle: (id) =>
    apiRequest('GET', `/api/crews/${id}/battle/active`, null, 'optional'),

  voteBattle: (battleId, votedCrewId) =>
    apiRequest('POST', `/api/crew-battles/${battleId}/vote`, { voted_crew_id: votedCrewId }),

  acceptBattle: (battleId) =>
    apiRequest('POST', `/api/crew-battles/${battleId}/accept`),

  declineBattle: (battleId) =>
    apiRequest('POST', `/api/crew-battles/${battleId}/decline`),

  getMessages: (id, before) => {
    let path = `/api/crews/${id}/messages?limit=50`;
    if (before) path += `&before=${encodeURIComponent(before)}`;
    return apiRequest('GET', path);
  },

  sendMessage: (id, content, replyToMessageId) =>
    apiRequest('POST', `/api/crews/${id}/messages`, { content, reply_to_message_id: replyToMessageId || undefined }),

    deleteMessage: (messageId) =>
    apiRequest('DELETE', `/api/crew-messages/${messageId}`),
  pinMessage: (messageId) =>
    apiRequest('POST', `/api/crew-messages/${messageId}/pin`),
  unpinMessage: (messageId) =>
    apiRequest('DELETE', `/api/crew-messages/${messageId}/pin`),
  getPinnedMessages: (crewId) =>
    apiRequest('GET', `/api/crews/${crewId}/pinned`),
  reactToMessage: (messageId, emoji) =>
    apiRequest('POST', `/api/crew-messages/${messageId}/reactions`, { emoji }),
  removeReaction: (messageId) =>
    apiRequest('DELETE', `/api/crew-messages/${messageId}/reactions`),
  getReactions: (messageIds) =>
    apiRequest('POST', '/api/crew-messages/reactions/batch', { message_ids: messageIds }),
    leaveCrew: (crewId) =>
    apiRequest('POST', '/api/crews/leave', { crew_id: crewId }),
  kickMember: (crewId, targetUserId) =>
    apiRequest('POST', `/api/crews/${crewId}/kick`, { target_user_id: targetUserId }),
  setLocked: (crewId, locked) =>
    apiRequest('POST', `/api/crews/${crewId}/lock`, { locked }),
	
  getGovernanceWorkspace: (crewId) =>
    apiRequest('GET', `/api/crews/${crewId}/governance/workspace`),

  getGovernanceHistory: (crewId, limit = 50) =>
    apiRequest(
      'GET',
      `/api/crews/${crewId}/governance/history?limit=${limit}`
    ),

  respondToOfficerAppointment: (appointmentId, accept) =>
    apiRequest(
      'POST',
      `/api/crew-role-appointments/${appointmentId}/respond`,
      { accept }
    ),

	
  getTreasury: (crewId) =>
    apiRequest('GET', `/api/crews/${crewId}/treasury`),

 createTreasuryContribution: (crewId, data) =>
    apiRequest(
      'POST',
      `/api/crews/${crewId}/treasury/contributions`,
      data
    ),
	
  createEarningsDistribution: (crewId, data) =>
    apiRequest(
      'POST',
      `/api/crews/${crewId}/treasury/distributions`,
      data
    ),

  approveEarningsDistribution: (distributionId) =>
    apiRequest(
      'POST',
      `/api/crew-treasury-distributions/${distributionId}/approve`
    ),

  getTreasuryAuditHistory: (crewId, limit = 50) =>
    apiRequest(
      'GET',
      `/api/crews/${crewId}/treasury/audit?limit=${limit}`
    ),

	  // Crew Treasury — shared subscriptions
  createCrewSubscription: (crewId, data) =>
    apiRequest(
      'POST',
      `/api/crews/${crewId}/treasury/subscriptions`,
      data
    ),

  updateCrewSubscription: (subscriptionId, data) =>
    apiRequest(
      'PATCH',
      `/api/crew-treasury-subscriptions/${subscriptionId}`,
      data
    ),

  // Crew Treasury — shared assets
  createCrewAsset: (crewId, data) =>
    apiRequest(
      'POST',
      `/api/crews/${crewId}/treasury/assets`,
      data
    ),

  updateCrewAsset: (assetId, data) =>
    apiRequest(
      'PATCH',
      `/api/crew-treasury-assets/${assetId}`,
      data
    ),

    createSpendRequest: (
    crewId,
    amount,
    currencyCode,
    reason,
    category,
    purchaserUserId
  ) =>
    apiRequest('POST', `/api/crews/${crewId}/spend`, {
      amount: String(amount),
      currency_code: currencyCode,
      reason,
      category,
      purchaser_user_id: purchaserUserId,
    }),

  approveSpendRequest: (requestId) =>
    apiRequest(
      'POST',
      `/api/crew-treasury-spends/${requestId}/approve`
    ),

  cosignSpendRequest: (requestId) =>
    apiRequest(
      'POST',
      `/api/crew-treasury-spends/${requestId}/cosign`
    ),

  vetoSpendRequest: (requestId, reason) =>
    apiRequest(
      'POST',
      `/api/crew-treasury-spends/${requestId}/veto`,
      { reason }
    ),


  setRole: (crewId, targetUserId, role) =>
  apiRequest('POST', `/api/crews/${crewId}/roles`, {
    target_user_id: targetUserId,
    role,
  }),
	  getRoleDelegations: (crewId) =>
    apiRequest('GET', `/api/crews/${crewId}/delegations`),

  grantRoleDelegation: (crewId, targetUserId, permission) =>
    apiRequest('POST', `/api/crews/${crewId}/delegations`, {
      target_user_id: targetUserId,
      permission,
    }),

  revokeRoleDelegation: (crewId, targetUserId, permission) =>
    apiRequest('DELETE', `/api/crews/${crewId}/delegations`, {
      target_user_id: targetUserId,
      permission,
    }),

	  removeOfficerRole: (crewId, targetUserId) =>
    apiRequest('DELETE', `/api/crews/${crewId}/roles`, {
      target_user_id: targetUserId,
    }),
	
  getWalletTransactions: (crewId, limit = 30) =>
    apiRequest('GET', `/api/crews/${crewId}/wallet/transactions?limit=${limit}`),
  
  initiateSpend: (crewId, amountUsd, reason) =>
    apiRequest('POST', `/api/crews/${crewId}/spend`, {
      amount: String(amountUsd),
      currency_code: 'USD',
      reason,
    }),

  cosignSpend: (transactionId) =>
    apiRequest('POST', `/api/crew-spends/${transactionId}/cosign`),
  vetoSpend: (transactionId, vetoReason) =>
    apiRequest('POST', `/api/crew-spends/${transactionId}/veto`, { veto_reason: vetoReason }),
  flagSpend: (transactionId, reason) =>
    apiRequest('POST', `/api/crew-spends/${transactionId}/flag`, { reason }),
  setRules: (crewId, rules) =>
    apiRequest('POST', `/api/crews/${crewId}/rules`, { rules }),
  muteMember: (crewId, targetUserId, durationHours, reason) =>
    apiRequest('POST', `/api/crews/${crewId}/mute`, { target_user_id: targetUserId, duration_hours: durationHours, reason }),
    disbandCrew: (crewId) =>
    apiRequest('POST', `/api/crews/${crewId}/disband`),
    inviteToCrew: (crewId, targetUsername) =>
    apiRequest('POST', `/api/crews/${crewId}/invite`, { target_username: targetUsername }),
  requestToJoin: (crewId, application = {}) =>
  apiRequest('POST', `/api/crews/${crewId}/request-join`, {
    application,
  }),

updateRecruitment: (crewId, recruitmentMode, recruitmentConfig = {}) =>
  apiRequest('PATCH', `/api/crews/${crewId}/recruitment`, {
    recruitment_mode: recruitmentMode,
    recruitment_config: recruitmentConfig,
  }),
  respondToJoinRequest: (requestId, accept) =>
    apiRequest('POST', `/api/crew-join-requests/${requestId}/respond`, { accept }),
  getMyPendingInvites: () =>
    apiRequest('GET', '/api/crews/invites/pending'),
  getPendingJoinRequests: (crewId) =>
    apiRequest('GET', `/api/crews/${crewId}/requests/pending`),
};

const DmAPI = {
  getSocketTicket: (channelId) =>
    apiRequest(
      'POST',
      `/api/dm/channels/${channelId}/ws-ticket`
    ),

  getChannels: () =>
    apiRequest('GET', '/api/dm/channels'),

  getOrCreateChannel: (targetUserId) =>
    apiRequest('POST', '/api/dm/channels', {
      target_user_id: targetUserId
    }),

  getMessages: (channelId, before) => {
    let path = `/api/dm/channels/${channelId}/messages?limit=50`;
    if (before) path += `&before=${encodeURIComponent(before)}`;
    return apiRequest('GET', path);
  },

  uploadAttachment: async (channelId, file) => {
    const token = await getFreshToken();

    if (!token) {
      throw new Error('NOT_AUTHENTICATED');
    }

    const form = new FormData();
    form.append('file', file, file.name);

    const response = await fetch(
      `${API_BASE}/api/dm/channels/${channelId}/attachments`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`
        },
        body: form
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Attachment upload failed');
    }

    return data.attachment;
  },

  getAttachmentBlob: async (attachmentId) => {
    const token = await getFreshToken();

    if (!token) {
      throw new Error('NOT_AUTHENTICATED');
    }

    const response = await fetch(
      `${API_BASE}/api/dm/attachments/${encodeURIComponent(attachmentId)}`,
      {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    if (!response.ok) {
      let message = 'Unable to open attachment';

      try {
        const data = await response.json();
        message = data.error || message;
      } catch (error) {}

      throw new Error(message);
    }

    return response.blob();
  },

	  deleteAttachment: (attachmentId) =>
    apiRequest(
      'DELETE',
      `/api/dm/attachments/${encodeURIComponent(attachmentId)}`
    ),

  sendMessage: (channelId, content, replyToMessageId, attachmentIds = []) =>
    apiRequest(
      'POST',
      `/api/dm/channels/${channelId}/messages`,
      {
        content,
        reply_to_message_id: replyToMessageId || undefined,
        attachment_ids: attachmentIds
      }
    ),

  reactToMessage: (messageId, emoji) =>
    apiRequest('POST', `/api/dm-messages/${messageId}/reactions`, {
      emoji
    }),

  removeReaction: (messageId) =>
    apiRequest('DELETE', `/api/dm-messages/${messageId}/reactions`),

  getReactions: (messageIds) =>
    apiRequest('POST', '/api/dm-messages/reactions/batch', {
      message_ids: messageIds
    }),
};


/* --- Work Marketplace --- */
const WorkAPI = {
  listOpportunities: (filters = {}) => {
    const params = new URLSearchParams({ limit: '20', offset: '0' });
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        params.set(key, String(value));
      }
    });
    return apiRequest('GET', `/api/work/opportunities?${params}`, null, 'optional');
  },

  getOpportunity: (id) =>
    apiRequest('GET', `/api/work/opportunities/${encodeURIComponent(id)}`, null, 'optional'),

  createOpportunity: (data) =>
    apiRequest('POST', '/api/work/opportunities', data),

  publishOpportunity: (id) =>
    apiRequest('POST', `/api/work/opportunities/${encodeURIComponent(id)}/publish`),

  listApplications: (opportunityId, filters = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        params.set(key, String(value));
      }
    });
    return apiRequest(
      'GET',
      `/api/work/opportunities/${encodeURIComponent(opportunityId)}/applications?${params}`
    );
  },

  getMyWork: () =>
    apiRequest('GET', '/api/work/my-work'),

  apply: (opportunityId, data) =>
    apiRequest('POST', `/api/work/opportunities/${encodeURIComponent(opportunityId)}/applications`, data),

  applyAsCrew: (opportunityId, data) =>
    apiRequest('POST', `/api/work/opportunities/${encodeURIComponent(opportunityId)}/crew-applications`, data),

  updateApplication: (id, status) =>
    apiRequest('PATCH', `/api/work/applications/${encodeURIComponent(id)}/status`, { status }),

  withdrawApplication: (id) =>
    apiRequest('POST', `/api/work/applications/${encodeURIComponent(id)}/withdraw`),

  voteCrewApplication: (id, vote) =>
    apiRequest('POST', `/api/work/applications/${encodeURIComponent(id)}/vote`, { vote }),

  acceptCrewApplicationRole: (id) =>
    apiRequest('POST', `/api/work/applications/${encodeURIComponent(id)}/accept-role`),

  hire: (applicationId, data = {}) =>
    apiRequest('POST', `/api/work/applications/${encodeURIComponent(applicationId)}/hire`, data),

  acceptEngagementRole: (id) =>
    apiRequest('POST', `/api/work/engagements/${encodeURIComponent(id)}/accept-role`),

  activateEngagement: (id) =>
    apiRequest('POST', `/api/work/engagements/${encodeURIComponent(id)}/activate`),

  getWorkspace: (id) =>
    apiRequest('GET', `/api/work/engagements/${encodeURIComponent(id)}/workspace`),
  
  payEngagement: (id) =>
    apiRequest('POST', `/api/work/engagements/${encodeURIComponent(id)}/pay`),

  createMilestone: (id, data) =>
    apiRequest('POST', `/api/work/engagements/${encodeURIComponent(id)}/milestones`, data),

  submitDeliverable: (id, data) =>
    apiRequest('POST', `/api/work/engagements/${encodeURIComponent(id)}/deliverables`, data),

  reviewSubmission: (id, data) =>
    apiRequest('POST', `/api/work/submissions/${encodeURIComponent(id)}/review`, data),

  respondToRevision: (id, message) =>
    apiRequest('POST', `/api/work/submissions/${encodeURIComponent(id)}/revision-response`, { message }),

  submitTimeEntry: (id, data) =>
    apiRequest('POST', `/api/work/engagements/${encodeURIComponent(id)}/time-entries`, data),

  reviewTimeEntry: (id, decision) =>
    apiRequest('POST', `/api/work/time-entries/${encodeURIComponent(id)}/review`, { decision }),

  createReview: (id, data) =>
    apiRequest('POST', `/api/work/engagements/${encodeURIComponent(id)}/reviews`, data),

  getReviews: (filters = {}) => {
    const params = new URLSearchParams(filters);
    return apiRequest('GET', `/api/work/reviews?${params}`, null, 'optional');
  },

  openDispute: (id, data) =>
    apiRequest('POST', `/api/work/engagements/${encodeURIComponent(id)}/disputes`, data),

  getDispute: (id) =>
    apiRequest('GET', `/api/work/disputes/${encodeURIComponent(id)}`),

  sendDisputeMessage: (id, message) =>
    apiRequest('POST', `/api/work/disputes/${encodeURIComponent(id)}/messages`, { message }),

  getAdminDisputes: (status = '') =>
    apiRequest('GET', `/api/admin/work/disputes${status ? `?status=${encodeURIComponent(status)}` : ''}`),
	
    getAdminDispute: (id) =>
    apiRequest('GET', `/api/admin/work/disputes/${encodeURIComponent(id)}`),

  markDisputeUnderReview: (id) =>
    apiRequest('POST', `/api/admin/work/disputes/${encodeURIComponent(id)}/under-review`),
  
 sendAdminDisputeMessage: (id, message) =>
    apiRequest(
      'POST',
      `/api/admin/work/disputes/${encodeURIComponent(id)}/messages`,
      { message },
    ),

  resolveDispute: (id, resolution_summary) =>
    apiRequest('POST', `/api/admin/work/disputes/${encodeURIComponent(id)}/resolve`, { resolution_summary }),
};


const SearchAPI = {
  search: (q) =>
    apiRequest('GET', `/api/search?q=${encodeURIComponent(q)}`),
};
function avatarInnerHTML(photoUrl, fallbackInitial) {
  const fallback = String(fallbackInitial || 'A')
    .replace(/[&<>"']/g, character => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[character]);

  if (
    typeof photoUrl === 'string' &&
    /^\/api\/profile\/media\/[a-f0-9-]+$/i.test(photoUrl)
  ) {
    return `
      <img
        data-profile-media-url="${photoUrl}"
        data-profile-fallback="${fallback}"
        alt="Profile photograph"
        class="avatar-photo"
        style="width:100%;height:100%;object-fit:cover;border-radius:inherit;"
      />
    `;
  }

  return fallback;
}

function hydrateProtectedProfileImages(root = document) {
  if (!root) return;

  const images = [];

  if (root.matches?.('[data-profile-media-url]')) {
    images.push(root);
  }

  root.querySelectorAll?.('[data-profile-media-url]')
    .forEach(image => images.push(image));

  images.forEach(image => {
    if (
      image.dataset.profileMediaLoading === 'true' ||
      image.dataset.profileMediaLoaded === 'true'
    ) {
      return;
    }

    const mediaUrl = image.dataset.profileMediaUrl;

    if (!mediaUrl) return;

    image.dataset.profileMediaLoading = 'true';

    AURUM.ProfileAPI.loadMediaURL(mediaUrl)
      .then(objectUrl => {
        if (!image.isConnected) {
          URL.revokeObjectURL(objectUrl);
          return;
        }

        image.src = objectUrl;
        image.dataset.profileMediaLoaded = 'true';
        image.dataset.profileMediaLoading = 'false';
      })
      .catch(error => {
        if (!image.isConnected) return;

        console.warn(
          '[AURUM] Profile image failed:',
          error.message
        );

        image.replaceWith(
          document.createTextNode(
            image.dataset.profileFallback || 'A'
          )
        );
      });
  });
}

/* ============================================================
   UI HELPERS
============================================================ */

function showToast(message, type = 'default', duration = 3000) {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className   = `toast ${type}`;
  toast.textContent = message;
  document.body.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity    = '0';
    toast.style.transition = 'opacity 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

/* League promotion toast — gold animated */
function showLeaguePromotion(leagueName) {
  const existing = document.querySelector('.promotion-toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className = 'promotion-toast';
  toast.innerHTML = `
    <div class="promo-toast-inner">
      <span class="promo-toast-icon">🏆</span>
      <div>
        <p class="promo-toast-title">League Promotion!</p>
        <p class="promo-toast-body">You've been promoted to ${leagueName} League</p>
      </div>
    </div>
  `;
  document.body.appendChild(toast);

  /* Inject styles once */
  if (!document.getElementById('promo-toast-styles')) {
    const s = document.createElement('style');
    s.id = 'promo-toast-styles';
    s.textContent = `
      .promotion-toast {
        position: fixed;
        top: 80px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 9000;
        animation: promoSlideIn 0.5s cubic-bezier(0.34,1.56,0.64,1) forwards,
                   promoFadeOut 0.4s ease 4.6s forwards;
      }
      .promo-toast-inner {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 14px 20px;
        background: linear-gradient(135deg, #1A1200, #0F0A00);
        border: 1px solid #C9A84C;
        border-radius: 14px;
        box-shadow: 0 0 32px rgba(201,168,76,0.4);
        white-space: nowrap;
      }
      .promo-toast-icon { font-size: 1.5rem; animation: goldPulse 1s ease infinite; }
      .promo-toast-title {
        font-size: 11px;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: #C9A84C;
        font-family: 'DM Sans', sans-serif;
      }
      .promo-toast-body {
        font-size: 14px;
        color: #F5F5F0;
        font-family: 'DM Sans', sans-serif;
        font-weight: 500;
      }
      @keyframes promoSlideIn {
        from { opacity: 0; transform: translateX(-50%) translateY(-20px) scale(0.9); }
        to   { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); }
      }
      @keyframes promoFadeOut {
        to { opacity: 0; transform: translateX(-50%) translateY(-10px); }
      }
      @keyframes goldPulse {
        0%,100% { filter: drop-shadow(0 0 4px rgba(201,168,76,0.6)); }
        50%      { filter: drop-shadow(0 0 12px rgba(201,168,76,1)); }
      }
    `;
    document.head.appendChild(s);
  }

  setTimeout(() => toast.remove(), 5200);
}

function formatAmount(amount) {
  if (amount >= 1000000) return `$${(amount / 1000000).toFixed(1)}M`;
  if (amount >= 1000)    return `$${(amount / 1000).toFixed(1)}K`;
  return `$${Number(amount).toFixed(2)}`;
}

function formatAurum(amount) {
  if (amount >= 1000000) return `₳${(amount / 1000000).toFixed(1)}M`;
  if (amount >= 1000)    return `₳${(amount / 1000).toFixed(1)}K`;
  return `₳${Number(amount).toFixed(2)}`;
}

function formatNumber(num) {
  return Number(num || 0).toLocaleString();
}

function getLeagueBadge(league) {
  const map = {
    bronze:    'badge-bronze',
    silver:    'badge-silver',
    gold:      'badge-gold-lg',
    sovereign: 'badge-sovereign',
  };
  return map[league?.toLowerCase()] || 'badge-muted';
}

function timeAgo(dateString) {
  const date = new Date(dateString);
  const now  = new Date();
  const diff = Math.floor((now - date) / 1000);

  if (diff < 60)    return 'just now';
  if (diff < 3600)  return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function formatCountdown(seconds) {
  if (!seconds || seconds <= 0) return 'Ended';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h remaining`;
  if (h > 0) return `${h}h ${m}m remaining`;
  return `${m}m remaining`;
}

/* ============================================================
   PROFILE CACHE
   Cache /api/auth/me in localStorage. Refresh if > 5 min stale.
============================================================ */
const ProfileCache = {
  KEY:      'aurum_profile_cache',
  TTL_MS:   5 * 60 * 1000,

  get() {
    try {
      const raw = localStorage.getItem(this.KEY);
      if (!raw) return null;
      const { data, ts } = JSON.parse(raw);
      if (Date.now() - ts > this.TTL_MS) return null;
      return data;
    } catch { return null; }
  },

  set(data) {
    try {
      localStorage.setItem(this.KEY, JSON.stringify({ data, ts: Date.now() }));
    } catch { /* storage full — ignore */ }
  },

  clear() {
    localStorage.removeItem(this.KEY);
  },
};

/* ============================================================
   BACK NAVIGATION
   Makes the phone/browser back button close whatever's open
   instead of leaving the app. Works generically off two things
   every screen already uses: any element with class
   "modal-overlay" being shown/hidden via style.display, and
   App.navigate() switching bottom-nav tabs. No individual modal
   or page file needs to be touched — this observes the pattern
   rather than hooking each call site.
   Known gap: the notification dropdown (uses a CSS class, not
   style.display) isn't covered yet — low priority, can add later
   if it turns out to matter.
============================================================ */
const BackNav = {
  stack: [],
  suppressPop: false,

  init() {
    history.replaceState({ aurumRoot: true }, '');
    window.addEventListener('popstate', (event) => {
  this.handlePopState(event);
});

    const observer = new MutationObserver((mutations) => {
      mutations.forEach(m => {
        if (m.attributeName !== 'style') return;
        const el = m.target;
        if (!el.classList || !el.classList.contains('modal-overlay')) return;

        const isOpen = el.style.display === 'flex';
        const idx = this.stack.findIndex(e => e.type === 'modal' && e.el === el);

        if (isOpen && idx === -1) {
          this.stack.push({ type: 'modal', el });
          if (!this.suppressPop) history.pushState({ aurumDepth: this.stack.length }, '');
        } else if (!isOpen && idx !== -1) {
          this.stack.splice(idx, 1);
          if (!this.suppressPop) {
            /* Closed via a Cancel/X button, not the back gesture —
               consume the matching history entry so Back still
               means Back next time, instead of piling up. */
            this.suppressPop = true;
            history.back();
            setTimeout(() => { this.suppressPop = false; }, 0);
          }
        }
      });
    });
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['style'],
      subtree: true,
    });
  },

  pushView(view) {
    if (this.suppressPop) return;
    if (view === 'ledger') return; /* home tab — no back-stack entry needed */
    const lastViewIdx = this.stack.findIndex(e => e.type === 'view');
    if (lastViewIdx !== -1) this.stack.splice(lastViewIdx, 1);
    this.stack.push({ type: 'view', view });
    history.pushState({ aurumDepth: this.stack.length }, '');
  },

  handlePopState(event) {
if (this.suppressPop) return;

/*
 * Ledger post-detail navigation owns its own browser-history
 * entries. Do not consume AURUM's page/modal navigation stack
 * while entering or leaving a Ledger discussion.
 */
if (event?.state?.aurumPostDetail) {
  if (window.App?.currentView !== 'ledger') {
    window.App?.navigate('ledger');
  }

  return;
}

if (
  window.App?.currentView === 'ledger' &&
  window.LedgerPage?.currentDetailPostId
) {
  return;
	}

const top = this.stack.pop();

if (!top) return;

this.suppressPop = true;

if (top.type === 'modal') {
  top.el.style.display = 'none';

} else if (top.type === 'view') {
  window.App?.navigate('ledger');
}

setTimeout(() => {
  this.suppressPop = false;
}, 0);

},
};

/* ============================================================
   EXPORT
============================================================ */
window.AURUM = {
  Auth,
  AuthAPI,
  OrganizationAPI,
  BackNav,
  AdminAPI,
  LeaderboardAPI,
  SkillRankingAPI,
  StatsAPI,
  LedgerAPI,
  LedgerMediaAPI,
  ArenaAPI,
  DuelAPI,
  TipsAPI,
  CommentsAPI,
  NotificationsAPI,
  SubAPI,
  ProfileAPI,
  BadgeAPI,
  SettingsAPI,
  WalletAPI,
  WorkAPI,
  FoundingAPI,
  MarketerAPI,
  CrewAPI,
  DmAPI,
  avatarInnerHTML,
  ProfileCache,
  showToast,
  showLeaguePromotion,
  formatAmount,
  formatAurum,
  formatNumber,
  getLeagueBadge,
  timeAgo,
  formatCountdown,
  LiveAPI,
};

// Automatically load protected profile images,
// including images added by dynamically rendered pages.
hydrateProtectedProfileImages();

const profileImageObserver = new MutationObserver(mutations => {
  mutations.forEach(mutation => {
    mutation.addedNodes.forEach(node => {
      if (node.nodeType === Node.ELEMENT_NODE) {
        hydrateProtectedProfileImages(node);
      }
    });
  });
});

profileImageObserver.observe(document.documentElement, {
  childList: true,
  subtree: true,
});

(() => {
  'use strict';

  const API = 'https://aurum-api.futurestack001.workers.dev';
  const CLAIM_KEY = 'aurum_external_judge_claim';
  const SESSION_KEY = 'aurum_external_judge_session';

  const $ = id => document.getElementById(id);

  let claimToken = sessionStorage.getItem(CLAIM_KEY) || '';
  let sessionToken = sessionStorage.getItem(SESSION_KEY) || '';
  let challengeId = null;
  let workspaceData = null;

  function status(message, type = '') {
    const el = $('access-status');
    el.textContent = message;
    el.className = `judge-status ${type}`;
  }

  function workspaceStatus(message, type = '') {
    const el = $('workspace-status');
    el.textContent = message;
    el.className = `judge-status ${type}`;
  }

  async function request(path, body = {}, token = null) {
    const headers = {
      'Content-Type': 'application/json',
    };

    if (token) {
      headers['X-Aurum-Judge-Session'] = token;
    }

    const response = await fetch(`${API}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || `Request failed (${response.status})`);
    }

    return data;
  }

  function getClaimToken() {
    const input = $('invitation-token').value.trim();
    return input || claimToken;
  }

  function saveClaimToken(token) {
    claimToken = token;
    sessionStorage.setItem(CLAIM_KEY, token);
    $('invitation-token').value = '';
    $('invitation-token').placeholder = 'Invitation token saved for this session';
  }

  async function acceptInvitation() {
    const token = getClaimToken();

    if (!token) {
      status('Enter the invitation token supplied by the competition creator.', 'error');
      return;
    }

    try {
      $('accept-invitation').disabled = true;
      status('Validating your invitation…');

      const result = await request(
        '/api/judging-invitations/accept',
        { token }
      );

      saveClaimToken(token);

      status(
        result.message || 'Invitation accepted. Checking verification status…',
        'success'
      );

      await checkVerificationStatus();
    } catch (error) {
      status(error.message, 'error');
    } finally {
      $('accept-invitation').disabled = false;
    }
  }

  async function checkVerificationStatus() {
    const token = getClaimToken();

    if (!token) {
      status('Enter your invitation or claim token first.', 'error');
      return;
    }

    try {
      status('Checking your verification status…');

      const result = await request(
        '/api/judging-invitations/status',
        { token }
      );

      saveClaimToken(token);

      challengeId = result.challenge.id;

		 const emailPanel = $('email-verification-panel');

      if (result.email_verified) {
        emailPanel.classList.add('judge-hidden');

        emailVerificationStatus(
          'Email ownership verified.',
          'success'
        );
      } else {
        emailPanel.classList.remove('judge-hidden');

        emailVerificationStatus(
          'Verify ownership of your invited email address before professional identity review.'
        );
      }

     status(
        result.verification_status === 'verified'
          ? result.workspace_ready
            ? 'Your identity is verified. Your judging workspace is ready.'
            : 'Your identity is verified. Access will activate when the creator opens the judging workspace.'
          : result.verification_status === 'rejected'
            ? 'Your professional verification was not approved. Contact AURUM support.'
            : result.email_verified
              ? 'Your email is verified. AURUM professional verification is still pending.'
              : 'Your invitation is accepted. Verify your email to continue.',
        result.workspace_ready ? 'success' : ''
      );

      if (result.verification_status === 'verified' && result.workspace_ready) {
        await establishSession();
      }
    } catch (error) {
      status(error.message, 'error');
    }
  }

	  function emailVerificationStatus(message, type = '') {
    const el = $('email-verification-status');
    el.textContent = message;
    el.className = `judge-status ${type}`;
  }

  async function sendEmailVerificationCode() {
    try {
      $('send-email-code').disabled = true;
      emailVerificationStatus('Sending verification code…');

      const result = await request(
        '/api/judging-invitations/email/send',
        { token: claimToken }
      );

      if (result.email_verified) {
        emailVerificationStatus('Your email is already verified.', 'success');
        await checkVerificationStatus();
        return;
      }

      emailVerificationStatus(
        `A verification code was sent to ${result.email}. It expires in 10 minutes.`,
        'success'
      );

      $('email-code-entry').classList.remove('judge-hidden');
      $('email-verification-code').focus();
    } catch (error) {
      emailVerificationStatus(error.message, 'error');
    } finally {
      $('send-email-code').disabled = false;
    }
  }

  async function verifyEmailCode() {
    const code = $('email-verification-code').value.trim();

    if (!/^\d{6}$/.test(code)) {
      emailVerificationStatus('Enter the six-digit code.', 'error');
      return;
    }

    try {
      $('verify-email-code').disabled = true;
      emailVerificationStatus('Verifying your email address…');

      await request(
        '/api/judging-invitations/email/verify',
        {
          token: claimToken,
          code,
        }
      );

      $('email-verification-code').value = '';

      emailVerificationStatus(
        'Email ownership verified. AURUM professional verification is the next step.',
        'success'
      );

      await checkVerificationStatus();
    } catch (error) {
      emailVerificationStatus(error.message, 'error');
    } finally {
      $('verify-email-code').disabled = false;
    }
  }

  async function establishSession() {
    try {
      const result = await request(
        '/api/judging-invitations/session',
        { token: claimToken }
      );

      sessionToken = result.session_token;
      sessionStorage.setItem(SESSION_KEY, sessionToken);

      challengeId = result.challenge.id;

      $('access-panel').classList.add('judge-hidden');
      $('workspace-panel').classList.remove('judge-hidden');

      $('challenge-title').textContent = result.challenge.title;
      $('judge-identity').textContent =
        `${result.judge.display_name} · ${result.judge.judge_role.replace('_', ' ')}`;
		      workspaceData = {
        ...(workspaceData || {}),
        judge_role: result.judge.judge_role,
      };

      await loadWorkspace();
      await loadDiscussion();
    } catch (error) {
      status(error.message, 'error');
    }
  }

  async function loadWorkspace() {
    if (!challengeId || !sessionToken) return;

    try {
      const response = await fetch(
        `${API}/api/challenges/${encodeURIComponent(challengeId)}/judging-workspace`,
        {
          headers: {
            'X-Aurum-Judge-Session': sessionToken,
          },
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Unable to load judging workspace');
      }

      workspaceData = data;

      if (!data.workspace || data.workspace.status !== 'open') {
        workspaceStatus('The judging workspace is not currently open.');
        return;
      }

      const conflict = data.judge_conflict_status;

      if (conflict === 'recused') {
        workspaceStatus(
          'You have been recused from this competition. Scoring is disabled.',
          'error'
        );
      } else if (conflict === 'clear') {
        workspaceStatus('Conflict declaration recorded. You may evaluate submissions.', 'success');
      } else {
        workspaceStatus('Declare any conflict of interest before scoring.');
      }

      $('judge-progress').textContent =
  `${data.progress.evaluated_entries} of ${data.progress.total_submissions} submissions evaluated`;

const lockButton = $('lock-scores');
const lockStatus = $('score-lock-status');

if (data.score_lock?.locked) {
  lockButton.classList.remove('judge-hidden');
  lockButton.disabled = true;
  lockButton.textContent = 'Evaluations permanently locked';

  lockStatus.classList.remove('judge-hidden');
  lockStatus.textContent =
    `You locked ${data.score_lock.score_count} evaluations. Your independent scores are final.`;
} else if (conflict === 'clear') {
  lockButton.classList.remove('judge-hidden');
  lockButton.disabled =
    data.progress.total_submissions === 0 ||
    data.progress.evaluated_entries !== data.progress.total_submissions;

  lockButton.textContent = lockButton.disabled
    ? 'Evaluate all submissions before locking'
    : 'Lock my evaluations';

  lockStatus.classList.add('judge-hidden');
} else {
  lockButton.classList.add('judge-hidden');
  lockStatus.classList.add('judge-hidden');
}

renderSubmissions(data);
		      const tiePanel = $('tie-break-panel');
      const tieSelect = $('tie-break-entry');
      const tieStatus = $('tie-break-status');
      const tieButton = $('submit-tie-break');

      const canParticipateInTieBreak =
        data.score_lock?.locked &&
        conflict === 'clear' &&
        (
          data.config?.tie_break_method === 'additional_panel_review' ||
          (
            data.config?.tie_break_method === 'lead_judge_review' &&
            data.judge_role === 'lead_judge'
          )
        );

      if (canParticipateInTieBreak) {
        tiePanel.classList.remove('judge-hidden');
        tieSelect.replaceChildren();

        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'Select tied submission';
        tieSelect.appendChild(placeholder);

        (data.submissions || []).forEach(entry => {
          const option = document.createElement('option');
          option.value = entry.entry_id;
          option.textContent =
            entry.display_name || entry.username || 'Participant';
          tieSelect.appendChild(option);
        });
      } else {
        tiePanel.classList.add('judge-hidden');
      }
    } catch (error) {
      workspaceStatus(error.message, 'error');
    }
  }

  function renderSubmissions(data) {
    const list = $('submissions-list');
    list.replaceChildren();

    const criteria = data.config?.criteria || [];
    const recused = data.judge_conflict_status === 'recused';
const canScore =
  data.workspace?.status === 'open' &&
  !data.score_lock?.locked &&
  (data.role !== 'judge' || data.judge_conflict_status === 'clear');

    if (!data.submissions?.length) {
      list.textContent = 'No submissions are available for judging yet.';
      return;
    }

    data.submissions.forEach(entry => {
      const card = document.createElement('article');
      card.className = 'judge-entry';

      const title = document.createElement('h3');
      title.textContent = entry.display_name || entry.username || 'Participant';

      const description = document.createElement('p');
      description.className = 'judge-muted';
      description.textContent = entry.proof_description || 'No written description provided.';

      const proofs = document.createElement('div');
      proofs.className = 'judge-proof';

      let proofUrls = entry.achievement_proof_urls || [];

if (typeof proofUrls === 'string') {
  try {
    proofUrls = JSON.parse(proofUrls);
  } catch {
    proofUrls = [];
  }
}

if (!Array.isArray(proofUrls)) proofUrls = [];

      if (!Array.isArray(proofUrls)) proofUrls = [];

      proofUrls.forEach((url, index) => {
        if (typeof url !== 'string') return;

        try {
          const parsed = new URL(url);
          if (!['http:', 'https:'].includes(parsed.protocol)) return;

          const link = document.createElement('a');
          link.href = parsed.href;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = `Open evidence ${index + 1}`;
          proofs.appendChild(link);
        } catch {
          // Ignore malformed evidence URLs.
        }
      });

      card.append(title, description, proofs);

      const existing = entry.my_score;

      if (existing) {
        const saved = document.createElement('div');
        saved.className = 'judge-status success';
        saved.textContent = `Evaluation submitted · Score ${existing.score_total}/${data.config.score_scale}`;
        card.appendChild(saved);
      } else if (!canScore) {
        const blocked = document.createElement('p');
        blocked.className = 'judge-muted';
        blocked.textContent = recused
  ? 'Scoring unavailable because you are recused.'
  : data.workspace?.status !== 'open'
    ? 'Scoring is unavailable because the judging workspace is closed.'
    : 'Declare that you have no conflict of interest before scoring.';
        card.appendChild(blocked);
      } else {
        const form = document.createElement('form');

        criteria.forEach(criterion => {
          const row = document.createElement('div');
          row.className = 'judge-score-row';

          const label = document.createElement('label');
          label.textContent =
            `${criterion.name} · ${criterion.weight}%`;

          const input = document.createElement('input');
          input.type = 'number';
          input.min = '0';
          input.max = String(data.config.score_scale);
          input.step = '0.1';
          input.required = true;
          input.dataset.criterion = criterion.name;
          input.placeholder = `0–${data.config.score_scale}`;

          row.append(label, input);
          form.appendChild(row);
        });

        const privateNotes = document.createElement('textarea');
        privateNotes.maxLength = 3000;
        privateNotes.placeholder = 'Private notes for the judging panel (optional)';
        privateNotes.style.cssText =
          'width:100%;margin:10px 0;padding:11px;background:var(--color-bg);color:var(--color-text);border:1px solid var(--color-border);border-radius:8px;';
        
        const feedback = document.createElement('textarea');
        feedback.maxLength = 2000;
        feedback.placeholder = 'Feedback that may be shared with the participant (optional)';
        feedback.style.cssText =
          'width:100%;margin:10px 0;padding:11px;background:var(--color-bg);color:var(--color-text);border:1px solid var(--color-border);border-radius:8px;';

        const submit = document.createElement('button');
        submit.type = 'submit';
        submit.className = 'judge-btn';
        submit.textContent = 'Submit evaluation';

        form.append(privateNotes, feedback, submit);

        form.addEventListener('submit', async event => {
          event.preventDefault();

          const criterionScores = {};

          for (const input of form.querySelectorAll('[data-criterion]')) {
            criterionScores[input.dataset.criterion] = Number(input.value);
          }

          try {
            submit.disabled = true;

            await request(
              `/api/challenges/${encodeURIComponent(challengeId)}/judging-workspace/entries/${encodeURIComponent(entry.entry_id)}/score`,
              {
                criterion_scores: criterionScores,
                private_notes: privateNotes.value,
                participant_feedback: feedback.value,
              },
              sessionToken
            );

            await loadWorkspace();
          } catch (error) {
            alert(error.message);
            submit.disabled = false;
          }
        });

        card.appendChild(form);
      }
      const consensus = entry.consensus;

      if (
        consensus?.required &&
        data.score_lock?.locked &&
        !recused
      ) {
        const panel = document.createElement('div');
        panel.className = 'judge-status';
        panel.style.marginTop = '12px';

        const heading = document.createElement('strong');
        heading.textContent = 'Consensus reconciliation';

        const progress = document.createElement('p');
        progress.textContent =
          `Round ${consensus.round_number || 1} · ` +
          `${consensus.votes_received} of ${consensus.eligible_judges} proposals`;

        panel.append(heading, progress);

        if (consensus.submitted_by_me) {
          const submitted = document.createElement('p');
          submitted.textContent =
            'Your proposal has been recorded for this round.';
          panel.appendChild(submitted);
        } else {
          const input = document.createElement('input');
          input.type = 'number';
          input.min = '0';
          input.max = String(data.config.score_scale || 100);
          input.step = '0.01';
          input.placeholder = 'Agreed score';
          input.style.cssText =
            'width:100%;padding:11px;margin-top:10px;' +
            'background:var(--color-bg);color:var(--color-text);' +
            'border:1px solid var(--color-border);border-radius:8px;';

          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'judge-btn';
          button.textContent = 'Submit consensus proposal';

          button.addEventListener('click', async () => {
            const value = Number(input.value);

            if (
              !input.value.trim() ||
              !Number.isFinite(value) ||
              value < 0 ||
              value > Number(data.config.score_scale || 100)
            ) {
              alert('Enter a valid consensus score.');
              return;
            }

            button.disabled = true;

            try {
              const result = await request(
                `/api/challenges/${encodeURIComponent(challengeId)}/judging-results/consensus`,
                {
                  entry_id: entry.entry_id,
                  proposed_score: value,
                },
                sessionToken
              );

              workspaceStatus(
                result.message || 'Consensus proposal recorded.',
                'success'
              );

              await loadWorkspace();
            } catch (error) {
              workspaceStatus(error.message, 'error');
              button.disabled = false;
            }
          });

          panel.append(input, button);
        }

        card.appendChild(panel);
      }
		
      list.appendChild(card);
    });
  }

	async function lockScores() {
  const confirmed = confirm(
    'Lock all your evaluations permanently? You will not be able to change your scores afterward.'
  );

  if (!confirmed) return;

  const button = $('lock-scores');

  try {
    button.disabled = true;
    button.textContent = 'Locking evaluations…';

    const result = await request(
      `/api/challenges/${encodeURIComponent(challengeId)}/judging-workspace/lock-scores`,
      {},
      sessionToken
    );

    workspaceStatus(
      result.message || 'Your evaluations have been locked.',
      'success'
    );

    await loadWorkspace();
  } catch (error) {
    workspaceStatus(error.message, 'error');
    button.disabled = false;
    button.textContent = 'Lock my evaluations';
  }
}

  async function declareConflict(decision) {
    try {
      const details = $('conflict-details').value.trim();

      if (decision === 'conflict' && details.length < 10) {
        throw new Error('Please describe the conflict in at least 10 characters.');
      }

      const result = await request(
        `/api/challenges/${encodeURIComponent(challengeId)}/judging-workspace/conflict`,
        { decision, details },
        sessionToken
      );

      workspaceStatus(
        result.conflict_status === 'recused'
          ? 'Conflict declared. You have been recused from scoring.'
          : 'No conflict declared. You may proceed with judging.',
        result.conflict_status === 'recused' ? 'error' : 'success'
      );

      await loadWorkspace();
    } catch (error) {
      workspaceStatus(error.message, 'error');
    }
  }

  async function loadDiscussion() {
    try {
      const response = await fetch(
        `${API}/api/challenges/${encodeURIComponent(challengeId)}/judging-workspace/discussion`,
        {
          headers: {
            'X-Aurum-Judge-Session': sessionToken,
          },
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Unable to load panel discussion');
      }

      const list = $('discussion-list');
      list.replaceChildren();

      (data.discussion || []).forEach(message => {
        const item = document.createElement('div');
        item.className = 'judge-message';

        const author = document.createElement('strong');
        author.textContent = message.display_name || 'Judge';

        const content = document.createElement('p');
        content.textContent = message.message;

        item.append(author, content);
        list.appendChild(item);
      });
    } catch (error) {
      $('discussion-list').textContent = error.message;
    }
  }

  async function sendDiscussion() {
    const message = $('discussion-message').value.trim();

    if (!message) return;

    try {
      await request(
        `/api/challenges/${encodeURIComponent(challengeId)}/judging-workspace/discussion`,
        { message },
        sessionToken
      );

      $('discussion-message').value = '';
      await loadDiscussion();
    } catch (error) {
      alert(error.message);
    }
  }

  function init() {
    $('accept-invitation').addEventListener('click', acceptInvitation);
	  $('send-email-code').addEventListener(
      'click',
      sendEmailVerificationCode
    );

    $('verify-email-code').addEventListener(
      'click',
      verifyEmailCode
    );
    $('check-status').addEventListener('click', checkVerificationStatus);
    $('declare-clear').addEventListener('click', () => declareConflict('clear'));
    $('declare-conflict').addEventListener('click', () => declareConflict('conflict'));
    $('send-discussion').addEventListener('click', sendDiscussion);
	$('lock-scores').addEventListener('click', lockScores);
	      $('submit-tie-break').addEventListener('click', async () => {
      const entryId = $('tie-break-entry').value;

      if (!entryId) {
        $('tie-break-status').textContent =
          'Select a submission first.';
        return;
      }

      if (!confirm(
        'Submit this tie-break decision? It cannot be changed afterward.'
      )) return;

      const button = $('submit-tie-break');
      button.disabled = true;
      button.textContent = 'Submitting decision…';

      try {
        await request(
          `/api/challenges/${encodeURIComponent(challengeId)}/judging-results/tie-break`,
          { entry_id: entryId },
          sessionToken
        );

        $('tie-break-status').textContent =
          'Your tie-break decision has been recorded.';

        await loadWorkspace();
      } catch (error) {
        $('tie-break-status').textContent = error.message;
        button.disabled = false;
        button.textContent = 'Submit tie-break decision';
      }
    });

    const params = new URLSearchParams(window.location.search);
    const tokenFromUrl = params.get('token');

    if (tokenFromUrl) {
      $('invitation-token').value = tokenFromUrl;
      history.replaceState({}, document.title, window.location.pathname);
    } else if (claimToken) {
      $('invitation-token').placeholder = 'Saved invitation token detected';
      checkVerificationStatus();
    } else {
      status('Enter the invitation token supplied by the competition creator.');
    }
  }

  init();
})();

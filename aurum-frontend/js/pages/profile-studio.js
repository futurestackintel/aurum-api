(() => {
  const $ = selector => document.querySelector(selector);

    let profile = null;
  let projects = [];
  let photoMediaId = null;
  let coverMediaId = null;
  let projectSaveInProgress = false;
	  const profileImageObjectURLs = new Map();

  async function displayProtectedImage(selector, mediaUrl, fallback) {
    const image = $(selector);

    const previousURL = profileImageObjectURLs.get(image);

    if (previousURL) {
      URL.revokeObjectURL(previousURL);
      profileImageObjectURLs.delete(image);
    }

    if (!mediaUrl) {
      image.src = emptyImage(fallback);
      return;
    }

    try {
      const objectURL = await AURUM.ProfileAPI.loadMediaURL(mediaUrl);

      profileImageObjectURLs.set(image, objectURL);
      image.src = objectURL;

    } catch (error) {
      console.error('[AURUM Profile Studio] Image loading failed:', error);
      image.src = emptyImage(fallback);

      setStatus(
        '#media-status',
        error.message || 'Unable to display this image.',
        true
      );
    }
  }

  const setStatus = (selector, message, error = false) => {
    const element = $(selector);
    if (!element) return;

    element.textContent = message;
    element.style.color = error ? '#E58B78' : 'var(--color-text-muted)';
  };

  const escapeHTML = value => {
    const node = document.createElement('span');
    node.textContent = value == null ? '' : String(value);
    return node.innerHTML;
  };

  const listValue = value =>
    value.split(',')
      .map(item => item.trim())
      .filter(Boolean)
      .slice(0, 20);

	function updateCompletion() {
  const checks = [
    Boolean($('#headline').value.trim()),
    Boolean($('#bio').value.trim()),
    Boolean($('#location').value.trim()),
    listValue($('#skills').value).length > 0,
    projects.length > 0,
  ];

  const completed = checks.filter(Boolean).length;
  const percentage = Math.round((completed / checks.length) * 100);

  $('#profile-completion-percent').textContent = `${percentage}%`;
  $('#profile-completion-bar').style.width = `${percentage}%`;

  const message = percentage === 100
    ? 'Your professional profile has all five recommended elements. You can continue refining it at any time.'
    : `${completed} of 5 recommended profile elements completed. Your photograph remains optional.`;

  $('#profile-completion-message').textContent = message;
	}

  const emptyImage = label => {
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="240" height="160">
        <rect width="100%" height="100%" fill="#1B1815"/>
        <text x="50%" y="50%" fill="#D4AF37"
          font-size="16" text-anchor="middle"
          dominant-baseline="middle">${label}</text>
      </svg>
    `;

    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  };

  function activateSection(name) {
    document.querySelectorAll('[data-section]').forEach(button => {
      button.classList.toggle('active', button.dataset.section === name);
    });

    document.querySelectorAll('[data-panel]').forEach(panel => {
      panel.classList.toggle('studio-hidden', panel.dataset.panel !== name);
    });

    $('#project-editor').classList.add('studio-hidden');
  }

  document.querySelectorAll('[data-section]').forEach(button => {
    button.addEventListener('click', () => activateSection(button.dataset.section));
  });

  async function loadProfile() {
    if (!window.AURUM?.ProfileAPI) {
      throw new Error('AURUM API is not available.');
    }

    const response = await AURUM.ProfileAPI.getMyProfile();

    profile = response.profile;

    $('#display-name').value = profile.display_name || '';
    $('#username').value = profile.username || '';
    $('#headline').value = profile.headline || '';
    $('#bio').value = profile.bio || '';
    $('#location').value = profile.location || '';
    $('#website').value = profile.website_url || '';

    $('#skills').value = (profile.skills || []).join(', ');
    $('#interests').value = (profile.interests || []).join(', ');

    $('#linkedin').value = profile.social_links?.linkedin || '';
    $('#github').value = profile.social_links?.github || '';
    $('#x-link').value = profile.social_links?.x || '';
    $('#instagram').value = profile.social_links?.instagram || '';

    $('#photo-visible').checked = profile.profile_photo_visible !== false;

	      $('#photo-warning').classList.toggle(
      'studio-hidden',
      profile.profile_photo_visible !== false
    );

    await displayProtectedImage(
      '#photo-preview',
      profile.profile_photo_url,
      'PROFILE PHOTO'
    );

    await displayProtectedImage(
      '#cover-preview',
      profile.cover_image_url,
      'PROFILE COVER'
    );

    photoMediaId = profile.profile_photo_media_id || null;
    coverMediaId = profile.cover_media_id || null;

    projects = profile.projects || [];

    renderProjects();
		updateCompletion();
  }

  async function saveIdentity() {
    setStatus('#identity-status', 'Saving...');

    try {
      await AURUM.SettingsAPI.updateProfile({
        bio: $('#bio').value,
      });

      await AURUM.ProfileAPI.updateProfile({
        headline: $('#headline').value,
        location: $('#location').value,
        website_url: $('#website').value,
      });

      setStatus('#identity-status', 'Your professional identity has been saved.');
			updateCompletion();
      AURUM.showToast('Identity updated.', 'gold');
    } catch (error) {
      setStatus('#identity-status', error.message || 'Unable to save identity.', true);
    }
  }

  async function uploadImage(file, purpose, progressSelector) {
    if (!file) return null;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      throw new Error('Use a JPEG, PNG or WebP image.');
    }

    if (file.size > 8 * 1024 * 1024) {
      throw new Error('Images must not exceed 8 MB.');
    }

    const result = await AURUM.ProfileAPI.uploadMedia(
      file,
      purpose,
      percent => {
        const progress = $(progressSelector);
        if (progress) progress.style.width = `${percent}%`;
      }
    );

    return result.asset;
  }

    async function handlePhotoUpload() {
    const input = $('#photo-file');
    const file = input.files[0];

    if (!file || input.disabled) return;

    input.disabled = true;
    setStatus('#media-status', 'Uploading photograph...');

    try {
      const asset = await uploadImage(
        file,
        'photo',
        '#photo-progress'
      );

      photoMediaId = asset.id;
            await displayProtectedImage(
        '#photo-preview',
        asset.media_url,
        'PROFILE PHOTO'
      );
		
      setStatus(
        '#media-status',
        'Photograph uploaded. Save image settings to apply it.'
      );

    } catch (error) {
      setStatus('#media-status', error.message, true);

    } finally {
      input.disabled = false;
      input.value = '';
      $('#photo-progress').style.width = '0%';
    }
	}

    async function handleCoverUpload() {
    const input = $('#cover-file');
    const file = input.files[0];

    if (!file || input.disabled) return;

    input.disabled = true;
    setStatus('#media-status', 'Uploading cover image...');

    try {
      const asset = await uploadImage(
        file,
        'cover',
        '#cover-progress'
      );

      coverMediaId = asset.id;
            await displayProtectedImage(
        '#cover-preview',
        asset.media_url,
        'PROFILE COVER'
      );

      setStatus(
        '#media-status',
        'Cover image uploaded. Save image settings to apply it.'
      );

    } catch (error) {
      setStatus('#media-status', error.message, true);

    } finally {
      input.disabled = false;
      input.value = '';
      $('#cover-progress').style.width = '0%';
    }
	}

  async function saveMedia() {
    const visible = $('#photo-visible').checked;

    if (!visible) {
      $('#photo-warning').classList.remove('studio-hidden');
    }

    setStatus('#media-status', 'Saving image settings...');

    try {
      await AURUM.ProfileAPI.updateProfile({
        profile_photo_media_id: photoMediaId,
        cover_media_id: coverMediaId,
        profile_photo_visible: visible,
      });

      setStatus('#media-status', 'Your profile imagery settings have been saved.');
      AURUM.showToast('Profile imagery updated.', 'gold');
    } catch (error) {
      setStatus('#media-status', error.message || 'Unable to save image settings.', true);
    }
  }

  async function saveExpertise() {
    setStatus('#expertise-status', 'Saving skills and links...');

    try {
      await AURUM.ProfileAPI.updateProfile({
        skills: listValue($('#skills').value),
        interests: listValue($('#interests').value),
        social_links: {
          linkedin: $('#linkedin').value.trim(),
          github: $('#github').value.trim(),
          x: $('#x-link').value.trim(),
          instagram: $('#instagram').value.trim(),
        },
      });

      setStatus('#expertise-status', 'Your skills and professional links have been saved.');
      updateCompletion();
			AURUM.showToast('Skills and links updated.', 'gold');
    } catch (error) {
      setStatus('#expertise-status', error.message || 'Unable to save details.', true);
    }
  }

  function renderProjects() {
    const container = $('#studio-project-list');

    if (!projects.length) {
      container.innerHTML = `
        <div class="studio-photo-note">
          <strong>Your portfolio starts here.</strong>
          <p>
            Add projects, professional work, personal builds or external
            accomplishments. You control which projects are public.
          </p>
        </div>
      `;
      return;
    }

    container.innerHTML = projects.map(project => `
      <article class="studio-project-item">
        <div>
          <h3>${escapeHTML(project.title)}</h3>
          <p>${escapeHTML(project.summary)}</p>
          <small>${project.visibility === 'private' ? 'Private project' : 'Public project'}</small>
        </div>

        <div class="studio-project-actions">
          <button class="btn btn-outline btn-sm"
                  data-edit-project="${escapeHTML(project.id)}">
            Edit
          </button>
          <button class="btn btn-ghost btn-sm"
                  data-delete-project="${escapeHTML(project.id)}">
            Delete
          </button>
        </div>
      </article>
    `).join('');

    container.querySelectorAll('[data-edit-project]').forEach(button => {
      button.addEventListener('click', () => {
        const project = projects.find(item => item.id === button.dataset.editProject);
        if (project) openProjectEditor(project);
      });
    });

    container.querySelectorAll('[data-delete-project]').forEach(button => {
      button.addEventListener('click', () => deleteProject(button.dataset.deleteProject));
    });
  }

  function openProjectEditor(project = null) {
    $('#project-editor').classList.remove('studio-hidden');

    $('#project-editor-title').textContent =
      project ? 'Edit portfolio project' : 'Add portfolio project';

    $('#project-id').value = project?.id || '';
    $('#project-cover-id').value = project?.cover_media_id || '';

    $('#project-title').value = project?.title || '';
    $('#project-summary').value = project?.summary || '';
    $('#project-description').value = project?.description || '';
    $('#project-role').value = project?.role || '';
    $('#project-technologies').value = (project?.technologies || []).join(', ');
    $('#project-url').value = project?.project_url || '';
    $('#repository-url').value = project?.repository_url || '';
    $('#project-outcome').value = project?.outcome || '';
    $('#project-started').value = project?.started_on || '';
    $('#project-completed').value = project?.completed_on || '';
    $('#project-visibility').value = project?.visibility || 'public';

    $('#project-cover-file').value = '';
    $('#project-status').textContent = '';

    $('#project-editor').scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  }

    async function saveProject() {
    if (projectSaveInProgress) return;

    const saveButton = $('#save-project');
    const coverInput = $('#project-cover-file');

    if (!saveButton || !coverInput) return;

    projectSaveInProgress = true;

    const originalButtonText = saveButton.textContent;

    saveButton.disabled = true;
    saveButton.textContent = 'Saving...';
    coverInput.disabled = true;

    setStatus('#project-status', 'Saving project...');

    try {
      let projectCoverId = $('#project-cover-id').value || null;

      const coverFile = coverInput.files[0];

      if (coverFile) {
        const asset = await uploadImage(
          coverFile,
          'project',
          '#project-progress'
        );

        projectCoverId = asset.id;
        $('#project-cover-id').value = asset.id;
        coverInput.value = '';
      }

      const data = {
        title: $('#project-title').value.trim(),
        summary: $('#project-summary').value.trim(),
        description: $('#project-description').value,
        role: $('#project-role').value,
        technologies: listValue($('#project-technologies').value),
        project_url: $('#project-url').value.trim(),
        repository_url: $('#repository-url').value.trim(),
        outcome: $('#project-outcome').value,
        started_on: $('#project-started').value || null,
        completed_on: $('#project-completed').value || null,
        visibility: $('#project-visibility').value,
        cover_media_id: projectCoverId,
      };

      const id = $('#project-id').value || null;

      await AURUM.ProfileAPI.saveProject(data, id);

      const refreshed = await AURUM.ProfileAPI.getMyProfile();
      projects = refreshed.profile.projects || [];

      renderProjects();
      updateCompletion();

      $('#project-editor').classList.add('studio-hidden');

      setStatus('#portfolio-status', 'Your portfolio has been updated.');
      AURUM.showToast('Project saved.', 'gold');

    } catch (error) {
      setStatus(
        '#project-status',
        error.message || 'Unable to save project.',
        true
      );

    } finally {
      projectSaveInProgress = false;

      saveButton.disabled = false;
      saveButton.textContent = originalButtonText;
      coverInput.disabled = false;

      $('#project-progress').style.width = '0%';
    }
	}

  async function deleteProject(id) {
    if (!confirm('Delete this portfolio project? This cannot be undone.')) return;

    try {
      await AURUM.ProfileAPI.deleteProject(id);

      const refreshed = await AURUM.ProfileAPI.getMyProfile();
      projects = refreshed.profile.projects || [];

      renderProjects();
			updateCompletion();

      setStatus('#portfolio-status', 'Project deleted.');
      AURUM.showToast('Project deleted.', 'gold');
    } catch (error) {
      setStatus('#portfolio-status', error.message || 'Unable to delete project.', true);
    }
  }

  $('#save-identity').addEventListener('click', saveIdentity);
  $('#photo-file').addEventListener('change', handlePhotoUpload);
  $('#cover-file').addEventListener('change', handleCoverUpload);
  $('#save-media').addEventListener('click', saveMedia);
  $('#save-expertise').addEventListener('click', saveExpertise);
  $('#new-project').addEventListener('click', () => openProjectEditor());
  $('#save-project').addEventListener('click', saveProject);

  $('#cancel-project').addEventListener('click', () => {
    $('#project-editor').classList.add('studio-hidden');
  });

  $('#photo-visible').addEventListener('change', event => {
    $('#photo-warning').classList.toggle(
      'studio-hidden',
      event.target.checked
    );
  });

  loadProfile().catch(error => {
    document.querySelector('.studio-content').innerHTML = `
      <section class="studio-panel">
        <h2>Profile Studio unavailable</h2>
        <p>${escapeHTML(error.message || 'Unable to load your profile.')}</p>
        <a class="btn btn-primary" href="/app.html">Return to AURUM</a>
      </section>
    `;
  });
})();

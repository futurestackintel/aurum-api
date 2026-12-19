window.PublicProfilePage = {
  username: null,
  standalone: false,
  isOwner: false,
  
    async open(containerId, username, standalone = false) {
  this.container = document.getElementById(containerId);
this.username = username;
this.standalone = standalone;
this.isOwner = false;
			
  if (!this.container) return;

  this.applyStyles();

  this.container.innerHTML = `
    <div class="aurum-profile-loading">
      <div class="profile-loading-mark">A</div>
      <p>Preparing your AURUM profile...</p>
    </div>
  `;

  try {
    const response = await AURUM.ProfileAPI.getProfile(username);
const profile = response.profile;

if (this.username !== username) return;

this.isOwner = !!profile.is_owner;
	      const isOrganization =
      profile.account_type === 'organization';

    const organization = profile.organization || null;

    const organizationVerified =
      !!profile.organization_verified;
		
        const name = profile.display_name || profile.username;

    const photoUrl = isOrganization
      ? organization?.logo_url
      : profile.profile_photo_url;

        const photo = photoUrl
      ? `<img
           ${/^\/api\/profile\/media\/[a-f0-9-]+$/i.test(photoUrl)
             ? `data-profile-media-url="${this.escape(photoUrl)}"
                data-profile-fallback="${this.escape(name.charAt(0).toUpperCase())}"`
             : `src="${this.escape(photoUrl)}"`
           }
           alt="${this.escape(name)}"
           class="aurum-profile-photo ${isOrganization ? 'organization-logo' : ''}"
         >`
      : `<div class="aurum-profile-photo-placeholder ${isOrganization ? 'organization-logo' : ''}">
           ${this.escape(name.charAt(0).toUpperCase())}
         </div>`;
    const projects = profile.projects || [];
    const skills = profile.skills || [];
    const interests = profile.interests || [];

    const links = profile.social_links || {};

    const socialLinks = Object.entries(links)
      .filter(([, url]) => url)
      .map(([key, url]) => `
        <a class="aurum-profile-link"
           href="${this.escape(url)}"
           target="_blank"
           rel="noopener noreferrer">
          ${this.escape(key)}
        </a>
      `).join('');

    const skillTags = skills.map(skill => `
      <span class="aurum-profile-tag">${this.escape(skill)}</span>
    `).join('');

    const interestTags = interests.map(item => `
      <span class="aurum-profile-tag muted">${this.escape(item)}</span>
    `).join('');

    const projectCards = projects.length
      ? projects.map(project => `
          <article class="aurum-project-card">
            ${
              project.cover_image_url
                ? `<div class="aurum-project-cover">
                    <img
     ${/^\/api\/profile\/media\/[a-f0-9-]+$/i.test(project.cover_image_url)
       ? `data-profile-media-url="${this.escape(project.cover_image_url)}"
          data-profile-fallback="PROJECT"`
       : `src="${this.escape(project.cover_image_url)}"`
     }
     alt="${this.escape(project.title)}"
     loading="lazy">
                  </div>`
                : `<div class="aurum-project-cover project-placeholder">
                    <span>PROJECT</span>
                  </div>`
            }

            <div class="aurum-project-content">
              <h4>${this.escape(project.title)}</h4>
              <p>${this.escape(project.summary)}</p>

              ${
                project.technologies?.length
                  ? `<div class="aurum-project-technologies">
                      ${project.technologies.map(tech =>
                        `<span>${this.escape(tech)}</span>`
                      ).join('')}
                    </div>`
                  : ''
              }

              <div class="aurum-project-actions">
                ${
                  project.project_url
                    ? `<a href="${this.escape(project.project_url)}"
                         target="_blank" rel="noopener noreferrer">
                         View project ↗
                       </a>`
                    : ''
                }

                ${
                  project.repository_url
                    ? `<a href="${this.escape(project.repository_url)}"
                         target="_blank" rel="noopener noreferrer">
                         Source code ↗
                       </a>`
                    : ''
                }
              </div>
            </div>
          </article>
        `).join('')
      : `
        <div class="aurum-profile-empty">
          <span class="empty-symbol">◇</span>
          <h4>No portfolio projects yet</h4>
          <p>Projects and demonstrated work will appear here.</p>
        </div>
      `;

    this.container.innerHTML = `
      <section class="aurum-profile-page ${isOrganization ? 'organization-profile' : ''}">

        <button class="btn btn-ghost profile-back-button"
                id="public-profile-back">
          ← Back
        </button>

        <header class="aurum-profile-hero">

          <div class="aurum-profile-cover">
  ${
    profile.cover_image_url
      ? `<img
           data-profile-media-url="${this.escape(profile.cover_image_url)}"
           alt="${this.escape(name)}'s profile cover"
           class="aurum-profile-cover-image"
           loading="eager"
         >`
      : ''
  }
</div>

          <div class="aurum-profile-identity">

            <div class="aurum-profile-photo-wrap">
              ${photo}
            </div>

            <div class="aurum-profile-identity-copy">

                            <div class="aurum-profile-name-line">
                <h1>${this.escape(name)}</h1>

                ${
                  isOrganization && organizationVerified
                    ? `
                      <span class="organization-verified-mark"
                            title="Verified AURUM organization">
                        ✓ Verified Organization
                      </span>
                    `
                    : profile.verified
                      ? '<span class="badge badge-gold">Verified</span>'
                      : ''
                }
              </div>
                            <div class="aurum-profile-handle">
                @${this.escape(profile.username)}
              </div>

              ${
                isOrganization
                  ? `
                    <p class="organization-profile-type">
                      ORGANIZATION ACCOUNT
                    </p>

                    ${
                      organization?.industry
                        ? `<p class="aurum-profile-headline">
                             ${this.escape(organization.industry)}
                           </p>`
                        : ''
                    }

                    ${
                      organization?.country
                        ? `<div class="aurum-profile-location">
                             ◎ ${this.escape(organization.country)}
                           </div>`
                        : ''
                    }
                  `
                  : `
                    ${
                      profile.headline
                        ? `<p class="aurum-profile-headline">
                             ${this.escape(profile.headline)}
                           </p>`
                        : ''
                    }

                    ${
                      profile.location
                        ? `<div class="aurum-profile-location">
                             ◎ ${this.escape(profile.location)}
                           </div>`
                        : ''
                    }
                  `
			  }
			  </div>

          </div>

          <div class="aurum-profile-action-row">

              ${
  profile.is_owner
    ? `
      <a class="btn btn-primary"
         href="/js/pages/profile-studio.html">
        Edit profile
      </a>

      <button class="btn btn-outline"
              id="public-profile-dashboard">
        Personal dashboard
      </button>
    `
    : `
      <button class="btn btn-primary"
              id="public-profile-follow">
        Follow
      </button>

      <button class="btn btn-outline"
              id="public-profile-message">
        Message
      </button>
    `
}

            <button class="btn btn-ghost"
                    id="public-profile-share">
              Share profile
            </button>

            <a class="btn btn-ghost"
   href="/passport.html?username=${encodeURIComponent(profile.username)}"
   id="public-profile-passport-link">
  Wealth Passport ↗
</a>

          </div>

        </header>

        <div class="aurum-profile-layout">

          <main class="aurum-profile-main">

            <section class="aurum-profile-section">
              <div class="aurum-profile-section-heading">
                <span class="profile-eyebrow">INTRODUCTION</span>
                <h2>About</h2>
              </div>

              <p class="aurum-profile-bio">
                ${this.escape(profile.bio || 'This member has not added an introduction yet.')}
              </p>

              ${
                profile.website_url
                  ? `<a class="aurum-profile-website"
                       href="${this.escape(profile.website_url)}"
                       target="_blank" rel="noopener noreferrer">
                       Visit website ↗
                     </a>`
                  : ''
              }

              <div class="aurum-profile-social-links">
                ${socialLinks}
              </div>
            </section>
${
  !isOrganization
    ? `
      <section class="aurum-profile-section">
        <div class="aurum-profile-section-heading">
          <span class="profile-eyebrow">CAPABILITIES</span>
          <h2>Skills & expertise</h2>
        </div>

        <div class="aurum-profile-tags">
          ${skillTags || '<p class="profile-muted">No skills added yet.</p>'}
        </div>
      </section>
    `
    : `
      <section class="organization-identity-card">
        <div class="organization-identity-heading">
          <span class="profile-eyebrow">
            ORGANIZATIONAL IDENTITY
          </span>
          <h2>Organization credentials</h2>
          <p>
            Verified organizational information associated
            with this AURUM account.
          </p>
        </div>

        <div class="organization-credential-grid">
          <div>
            <span>Legal name</span>
            <strong>
              ${this.escape(organization?.legal_name || name)}
            </strong>
          </div>

          <div>
            <span>Industry</span>
            <strong>
              ${this.escape(organization?.industry || 'Not specified')}
            </strong>
          </div>

          <div>
            <span>Country</span>
            <strong>
              ${this.escape(organization?.country || 'Not specified')}
            </strong>
          </div>

          <div>
            <span>Registration number</span>
            <strong>
              ${this.escape(organization?.registration_number || 'Not provided')}
            </strong>
          </div>
        </div>

        ${
          organization?.website_url
            ? `
              <a class="organization-website-link"
                 href="${this.escape(organization.website_url)}"
                 target="_blank"
                 rel="noopener noreferrer">
                Visit official website ↗
              </a>
            `
            : ''
        }
      </section>
    `
}

${
  isOrganization && profile.achievements?.length
    ? `
      <section class="aurum-profile-section organization-achievements">
        <div class="aurum-profile-section-heading">
          <span class="profile-eyebrow">
            ORGANIZATIONAL RECOGNITION
          </span>
          <h2>Achievements & impact</h2>
          <p>
            Recognition earned through organizational
            performance, credibility and contribution.
          </p>
        </div>

        <div class="organization-achievement-grid">
          ${profile.achievements.map(item => `
            <article class="organization-achievement-card">
              <span class="achievement-category">
                ${this.escape(item.category)}
              </span>

              <h3>${this.escape(item.title)}</h3>

              <p>${this.escape(item.description)}</p>

              <time>
                ${this.escape(
                  item.awarded_at
                    ? new Date(item.awarded_at).toLocaleDateString()
                    : ''
                )}
              </time>
            </article>
          `).join('')}
        </div>
      </section>
    `
    : ''
}

            ${
              interests.length
                ? `<section class="aurum-profile-section">
                    <div class="aurum-profile-section-heading">
                      <span class="profile-eyebrow">PERSONAL INTERESTS</span>
                      <h2>Interests</h2>
                    </div>
                    <div class="aurum-profile-tags">
                      ${interestTags}
                    </div>
                  </section>`
                : ''
            }

            <section class="aurum-profile-section">
              <div class="aurum-profile-section-heading">
                <span class="profile-eyebrow">DEMONSTRATED WORK</span>
                <h2>Portfolio</h2>
                <p>Selected projects, experience and accomplishments.</p>
              </div>

              <div class="aurum-portfolio-grid">
                ${projectCards}
              </div>
            </section>

            <section class="aurum-profile-section">
              <div class="aurum-profile-section-heading">
                <span class="profile-eyebrow">COMMUNITY</span>
                <h2>Public activity</h2>
              </div>

              <div id="public-profile-posts">
                <p class="profile-muted">Loading public activity...</p>
              </div>
            </section>

          </main>

          <aside class="aurum-profile-sidebar">

            <section class="aurum-profile-side-card">
              <span class="profile-eyebrow">AURUM IDENTITY</span>

              <div class="aurum-profile-stat">
                <strong>
                  ${profile.aurum_score == null
                    ? 'Hidden'
                    : this.escape(profile.aurum_score)}
                </strong>
                <span>AURUM Score</span>
              </div>

              <div class="aurum-profile-stat">
                <strong>
                  ${profile.league == null
                    ? 'Hidden'
                    : `${this.escape(profile.league)} League`}
                </strong>
                <span>League</span>
              </div>

              <div class="aurum-profile-stat">
                <strong>${this.escape(profile.challenge_wins ?? 0)}</strong>
                <span>Challenge wins</span>
              </div>

              <div class="aurum-profile-stat">
                <strong>${this.escape(profile.streak ?? 0)}</strong>
                <span>Current streak</span>
              </div>

            </section>

            <section class="aurum-profile-side-card">
              <span class="profile-eyebrow">COMMUNITY CONNECTIONS</span>

              <div class="aurum-profile-connection-row"
                   id="public-profile-social-counts">

                <button data-relationship-list="followers">
                  <strong>—</strong>
                  <span>Followers</span>
                </button>

                <button data-relationship-list="following">
                  <strong>—</strong>
                  <span>Following</span>
                </button>

              </div>
            </section>

            <section class="aurum-profile-side-card">
              <span class="profile-eyebrow">MEMBER SINCE</span>
              <p>
                ${profile.member_since
                  ? this.escape(new Date(profile.member_since).toLocaleDateString(undefined, {
                      month: 'long',
                      year: 'numeric'
                    }))
                  : 'AURUM member'}
              </p>
            </section>

          </aside>

        </div>
      </section>
    `;

    this.container.querySelector('#public-profile-back')
      ?.addEventListener('click', () => this.close());
	  this.container
  .querySelector('#public-profile-passport-link')
  ?.addEventListener('click', event => {
    event.preventDefault();

    sessionStorage.setItem(
      'aurum_passport_return_url',
      window.location.href
    );

    sessionStorage.setItem(
      'aurum_passport_username',
      profile.username
    );

    window.location.assign(
      `/passport.html?username=${encodeURIComponent(profile.username)}`
    );
  });
		    this.container.querySelector('#public-profile-dashboard')
      ?.addEventListener('click', () => {
        App.navigate('dashboard');
      });

    this.container.querySelector('#public-profile-message')
      ?.addEventListener('click', () => this.startMessage(profile));

    this.container.querySelector('#public-profile-share')
      ?.addEventListener('click', async () => {
        const url = `${location.origin}/public-profile.html?username=${encodeURIComponent(profile.username)}`;

        try {
          if (navigator.share) {
            await navigator.share({
              title: `${name} | AURUM`,
              text: `View ${name}'s AURUM profile.`,
              url,
            });
          } else {
            await navigator.clipboard.writeText(url);
            AURUM.showToast('Profile link copied.', 'gold');
          }
        } catch (error) {
          if (error.name !== 'AbortError') {
            AURUM.showToast('Unable to share this profile.', 'error');
          }
        }
      });

    const followButton = this.container.querySelector('#public-profile-follow');

    if (followButton) {
      try {
        const relationship = await AURUM.ProfileAPI.getRelationship(username);

        if (this.username !== username) return;

        this.renderRelationship(relationship);

        this.setFollowButton(!!relationship.following);

        followButton.addEventListener('click', async () => {
          followButton.disabled = true;

          try {
            const updated = followButton.dataset.following === 'true'
              ? await AURUM.ProfileAPI.unfollow(username)
              : await AURUM.ProfileAPI.follow(username);

            this.setFollowButton(updated.following);
            this.renderRelationship(updated);
          } catch (error) {
            AURUM.showToast(error.message || 'Could not update follow.', 'error');
          } finally {
            followButton.disabled = false;
          }
        });

      } catch (_) {
        followButton.remove();
      }
    } else if (!profile.is_owner) {
      try {
        const relationship = await AURUM.ProfileAPI.getRelationship(username);
        this.renderRelationship(relationship);
      } catch (_) {}
    }

    this.container.querySelectorAll('[data-relationship-list]')
      .forEach(button => {
        button.addEventListener('click', () =>
          this.showRelationshipList(button.dataset.relationshipList)
        );
      });

    if (window.App?.pendingProfileMessage?.toLowerCase() === profile.username.toLowerCase()) {
      window.App.pendingProfileMessage = null;
      await this.startMessage(profile);
      return;
    }

    try {
      const { posts } = await AURUM.ProfileAPI.getPublicPosts(username);

      if (this.username !== username) return;

      const postsEl = this.container.querySelector('#public-profile-posts');

      postsEl.innerHTML = posts?.length
        ? posts.map(post => this.postHTML(post)).join('')
        : '<p class="profile-muted">No public activity yet.</p>';

    } catch (_) {
      const postsEl = this.container.querySelector('#public-profile-posts');

      if (postsEl) {
        postsEl.innerHTML = '<p class="profile-muted">Public activity could not be loaded.</p>';
      }
    }

  } catch (error) {
    if (this.username !== username) return;

    const needsSignIn = /sign in/i.test(error.message || '');
    const signInUrl = `/app.html?profile=${encodeURIComponent(username)}`;

    this.container.innerHTML = `
      <section class="profile-wrap">
        <button class="btn btn-ghost" id="public-profile-back">← Back</button>
        <div class="empty-state">
          <h3>Profile unavailable</h3>
          <p>${this.escape(error.message || 'This profile cannot be viewed.')}</p>
          ${needsSignIn
            ? `<a class="btn btn-primary" href="${signInUrl}">Sign in to AURUM</a>`
            : ''}
        </div>
      </section>
    `;

    this.container.querySelector('#public-profile-back')
      ?.addEventListener('click', () => this.close());
  }
},

  renderRelationship(data) {
    const section = this.container?.querySelector('#public-profile-social-counts');
    if (!section) return;

    const followers = section.querySelector('[data-relationship-list="followers"]');
    const following = section.querySelector('[data-relationship-list="following"]');

    if (followers) {
      followers.innerHTML = `
        <strong>${Number(data.followers_count || 0).toLocaleString()}</strong>
        <span>Followers</span>
      `;
    }

    if (following) {
      following.innerHTML = `
        <strong>${Number(data.following_count || 0).toLocaleString()}</strong>
        <span>Following</span>
      `;
    }
  },

  async showRelationshipList(kind, offset = 0) {
    if (!['followers', 'following'].includes(kind)) return;

    const section = this.container?.querySelector('#public-profile-social-counts');
    if (!section) return;

    let panel = section.querySelector('.relationship-panel');

    if (!panel || offset === 0) {
      panel?.remove();

      panel = document.createElement('div');
      panel.className = 'relationship-panel';
      panel.dataset.kind = kind;

      panel.innerHTML = `
        <div class="relationship-panel-header">
          <div>
            <span class="relationship-panel-eyebrow">AURUM COMMUNITY</span>
            <h4>${kind === 'followers' ? 'Followers' : 'Following'}</h4>
          </div>
          <button type="button" class="relationship-close" aria-label="Close list">×</button>
        </div>
        <div class="relationship-users">
          <div class="relationship-loading">Loading members…</div>
        </div>
        <div class="relationship-pagination"></div>
      `;

      section.appendChild(panel);

      panel.querySelector('.relationship-close')?.addEventListener('click', () => panel.remove());
    }

    if (panel.dataset.kind !== kind) return;

    const list = panel.querySelector('.relationship-users');
    const pagination = panel.querySelector('.relationship-pagination');

    if (offset === 0) {
      list.innerHTML = '<div class="relationship-loading">Loading members…</div>';
      pagination.innerHTML = '';
    }

    try {
      const { users = [] } = await AURUM.ProfileAPI.listRelationships(
        this.username,
        kind,
        20,
        offset
      );

      if (!panel.isConnected || panel.dataset.kind !== kind) return;

      if (offset === 0) list.innerHTML = '';

      if (!users.length && offset === 0) {
        list.innerHTML = `
          <div class="relationship-empty">
            <span>◎</span>
            <strong>No members yet</strong>
            <p>There is nobody to display here yet.</p>
          </div>
        `;
        return;
      }

      users.forEach(user => {
        const card = document.createElement('div');
        card.className = 'relationship-user-card';

        const avatar = AURUM.avatarInnerHTML(
  user.profile_photo_url,
  this.escape(user.username).charAt(0).toUpperCase()
);

        card.innerHTML = `
          <a class="relationship-user-identity"
             href="/app.html?profile=${encodeURIComponent(user.username)}">
            <span class="relationship-avatar">${avatar}</span>
            <span class="relationship-user-copy">
              <strong>
                ${this.escape(user.display_name || user.username)}
                ${user.is_verified ? '<span class="relationship-verified">✓</span>' : ''}
              </strong>
              <small>@${this.escape(user.username)}</small>
              ${user.league ? `<small class="relationship-league">${this.escape(user.league)} League</small>` : ''}
            </span>
          </a>

          ${
            user.is_self
              ? ''
              : `<button
                  type="button"
                  class="relationship-follow-btn ${user.is_following ? 'is-following' : ''}"
                  data-username="${this.escape(user.username)}"
                  data-following="${!!user.is_following}"
                >${user.is_following ? 'Following' : 'Follow'}</button>`
          }
        `;

        list.appendChild(card);
      });

      panel.querySelectorAll('.relationship-follow-btn').forEach(button => {
        if (button.dataset.bound) return;
        button.dataset.bound = '1';

        button.addEventListener('click', async () => {
          const username = button.dataset.username;
          const wasFollowing = button.dataset.following === 'true';

          button.disabled = true;

          try {
            if (wasFollowing) {
              await AURUM.ProfileAPI.unfollow(username);
            } else {
              await AURUM.ProfileAPI.follow(username);
            }

            button.dataset.following = String(!wasFollowing);
            button.textContent = wasFollowing ? 'Follow' : 'Following';
            button.classList.toggle('is-following', !wasFollowing);

            AURUM.showToast(
              wasFollowing ? 'You unfollowed this member.' : 'You are now following this member.',
              'gold'
            );
          } catch (error) {
            AURUM.showToast(error.message || 'Could not update follow.', 'error');
          } finally {
            button.disabled = false;
          }
        });
      });

      pagination.innerHTML = users.length === 20
        ? `<button type="button" class="relationship-load-more">Load more members</button>`
        : '';

      pagination.querySelector('.relationship-load-more')?.addEventListener('click', event => {
        event.currentTarget.disabled = true;
        this.showRelationshipList(kind, offset + 20);
      });

    } catch (error) {
      list.innerHTML = `
        <div class="relationship-empty">
          <strong>Unable to load members</strong>
          <p>${this.escape(error.message || 'Please try again.')}</p>
          <button type="button" class="btn btn-outline btn-sm relationship-retry">Retry</button>
        </div>
      `;

      list.querySelector('.relationship-retry')?.addEventListener('click', () => {
        this.showRelationshipList(kind, offset);
      });
    }
  },
  async startMessage(profile) {
    if (!window.App) {
      window.location.href = `/app.html?message=${encodeURIComponent(profile.username)}`;
      return;
    }
    try {
      let userId = profile.user_id;
let profilePhoto = profile.profile_photo_url;

if (!userId) {
  const search = await SearchAPI.search(profile.username);
  const user = search.users?.find(
    u => u.username === profile.username
  );

  userId = user?.id;
  profilePhoto = profilePhoto || user?.profile_photo_url;
}
      if (!userId) throw new Error('This user is not available to message.');
      const { channel_id } = await AURUM.DmAPI.getOrCreateChannel(userId);
      App.navigate('messages');
      window.DmPage?.openThread(
  channel_id,
  profile.username,
  profilePhoto
);
    } catch (error) { AURUM.showToast(error.message || 'Could not start conversation.', 'error'); }
  },
  postHTML(post) {
    let media = '';
    if (post.media_urls) {
      try {
        const url = new URL(post.media_urls, location.origin);
        if (url.protocol === 'https:' || url.protocol === 'http:') media = `<img class="public-profile-post-media" src="${this.escape(url.href)}" alt="Post evidence" loading="lazy">`;
      } catch (_) { /* Ignore malformed evidence URL. */ }
    }
    return `<article class="public-profile-post"><time>${this.escape(post.created_at ? new Date(post.created_at).toLocaleDateString() : '')}</time>${post.title ? `<h4>${this.escape(post.title)}</h4>` : ''}<p>${this.escape(post.content || '')}</p>${media}</article>`;
  },
  applyStyles() {
  if (document.getElementById('public-profile-styles')) return;

  const style = document.createElement('style');
  style.id = 'public-profile-styles';

  style.textContent = `
    .aurum-profile-page {
      width: 100%;
      max-width: 1240px;
      margin: 0 auto;
      display: grid;
      gap: 28px;
      color: var(--color-text);
    }

	    .organization-profile .aurum-profile-hero {
      border-color: rgba(201, 168, 76, 0.35);
      background:
        radial-gradient(
          circle at 85% 10%,
          rgba(201, 168, 76, 0.09),
          transparent 35%
        ),
        var(--color-surface);
    }

    .organization-profile .aurum-profile-cover {
      background:
        radial-gradient(
          circle at 80% 20%,
          rgba(201, 168, 76, 0.28),
          transparent 34%
        ),
        linear-gradient(125deg, #292113, #11100e 65%, #302516);
    }

    .organization-profile .organization-logo {
      border-radius: 22px;
    }

    .organization-verified-mark {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 7px 12px;
      border: 1px solid rgba(201, 168, 76, 0.45);
      border-radius: 30px;
      background: rgba(201, 168, 76, 0.10);
      color: #D9BD72;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: .02em;
    }

    .organization-profile-type {
      display: inline-block;
      margin: 10px 0 0;
      padding: 6px 10px;
      border-radius: 6px;
      background: rgba(201, 168, 76, 0.09);
      color: var(--color-gold);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: .16em;
    }

    .organization-identity-card {
      padding: clamp(22px, 3vw, 32px);
      border: 1px solid rgba(201, 168, 76, 0.30);
      border-radius: 18px;
      background:
        radial-gradient(
          circle at 100% 0,
          rgba(201, 168, 76, 0.09),
          transparent 38%
        ),
        var(--color-surface);
    }

    .organization-identity-heading h2 {
      margin: 0;
      font-family: var(--font-display);
      font-size: 28px;
      font-weight: 500;
    }

    .organization-identity-heading p {
      color: var(--color-text-muted);
      line-height: 1.7;
    }

    .organization-credential-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
      margin-top: 24px;
    }

    .organization-credential-grid > div {
      display: grid;
      gap: 8px;
      min-width: 0;
      padding: 16px;
      border: 1px solid var(--color-border);
      border-radius: 12px;
      background: var(--color-surface-2);
    }

    .organization-credential-grid span {
      color: var(--color-text-muted);
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: .1em;
    }

    .organization-credential-grid strong {
      overflow-wrap: anywhere;
      font-size: 14px;
      font-weight: 600;
    }

    .organization-website-link {
      display: inline-block;
      margin-top: 22px;
      color: var(--color-gold);
      font-weight: 600;
      text-decoration: none;
    }

    .organization-website-link:hover {
      text-decoration: underline;
    }

	    .organization-achievement-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
    }

    .organization-achievement-card {
      min-width: 0;
      padding: 20px;
      border: 1px solid rgba(201, 168, 76, 0.25);
      border-radius: 14px;
      background:
        linear-gradient(
          145deg,
          rgba(201, 168, 76, 0.08),
          var(--color-surface-2)
        );
    }

    .organization-achievement-card h3 {
      margin: 12px 0 8px;
      font-size: 17px;
    }

    .organization-achievement-card p {
      color: var(--color-text-muted);
      font-size: 13px;
      line-height: 1.7;
    }

    .organization-achievement-card time {
      display: block;
      margin-top: 14px;
      color: var(--color-text-muted);
      font-size: 11px;
    }

    .achievement-category {
      color: var(--color-gold);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: .12em;
      text-transform: uppercase;
    }

    @media (max-width: 600px) {
      .organization-achievement-grid {
        grid-template-columns: 1fr;
      }
    }

    @media (max-width: 600px) {
      .organization-credential-grid {
        grid-template-columns: 1fr;
      }

      .organization-identity-card {
        padding: 20px 16px;
      }
    }

    .profile-back-button {
      justify-self: start;
    }

    .aurum-profile-hero {
      overflow: hidden;
      background: var(--color-surface);
      border: 1px solid var(--color-border);
      border-radius: 20px;
    }

    .aurum-profile-cover {
  position: relative;
  height: clamp(150px, 24vw, 270px);
  overflow: hidden;
  background:
    radial-gradient(circle at 75% 25%, #D4AF3725, transparent 38%),
    linear-gradient(125deg, #211c14, #11100e 65%, #292113);
  border-bottom: 1px solid var(--color-border);
}

.aurum-profile-cover-image {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
}

    .aurum-profile-identity {
      display: flex;
      align-items: flex-end;
      gap: 24px;
      padding: 0 34px;
      margin-top: -54px;
      position: relative;
    }

    .aurum-profile-photo-wrap {
      flex: 0 0 auto;
      padding: 5px;
      background: var(--color-surface);
      border: 1px solid var(--color-border-gold);
      border-radius: 50%;
    }

    .aurum-profile-photo,
    .aurum-profile-photo-placeholder {
      width: 112px;
      height: 112px;
      border-radius: 50%;
      object-fit: cover;
      display: grid;
      place-items: center;
      background: var(--color-surface-3);
      color: var(--color-gold);
      font-family: var(--font-display);
      font-size: 42px;
    }

    .aurum-profile-identity-copy {
      min-width: 0;
      padding-bottom: 8px;
    }

    .aurum-profile-name-line {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
    }

    .aurum-profile-name-line h1 {
      margin: 0;
      font-family: var(--font-display);
      font-size: clamp(30px, 4vw, 44px);
      font-weight: 500;
      overflow-wrap: anywhere;
    }

    .aurum-profile-handle,
    .aurum-profile-location {
      color: var(--color-text-muted);
      font-size: 14px;
      margin-top: 5px;
    }

    .aurum-profile-headline {
      font-size: 16px;
      line-height: 1.6;
      margin: 10px 0 0;
    }

    .aurum-profile-action-row {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      padding: 24px 34px 30px;
    }

    .aurum-profile-layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 290px;
      gap: 24px;
      align-items: start;
    }

    .aurum-profile-main,
    .aurum-profile-sidebar {
      display: grid;
      gap: 22px;
      min-width: 0;
    }

    .aurum-profile-section,
    .aurum-profile-side-card {
      padding: clamp(22px, 3vw, 32px);
      background: var(--color-surface);
      border: 1px solid var(--color-border);
      border-radius: 16px;
      min-width: 0;
    }

    .aurum-profile-section-heading {
      margin-bottom: 22px;
    }

    .profile-eyebrow {
      display: block;
      color: var(--color-gold);
      font-size: 11px;
      letter-spacing: .18em;
      font-weight: 600;
      margin-bottom: 9px;
    }

    .aurum-profile-section-heading h2 {
      font-family: var(--font-display);
      font-size: 30px;
      font-weight: 500;
      margin: 0;
    }

    .aurum-profile-section-heading p {
      color: var(--color-text-muted);
      line-height: 1.6;
      margin: 8px 0 0;
    }

    .aurum-profile-bio {
      font-size: 15px;
      line-height: 1.9;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      color: var(--color-text-muted);
    }

    .aurum-profile-website {
      display: inline-block;
      margin-top: 12px;
      color: var(--color-gold);
    }

    .aurum-profile-social-links,
    .aurum-profile-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 18px;
    }

    .aurum-profile-link,
    .aurum-profile-tag {
      display: inline-flex;
      align-items: center;
      padding: 9px 14px;
      border-radius: 30px;
      border: 1px solid var(--color-border);
      color: var(--color-text-muted);
      font-size: 13px;
      text-decoration: none;
      overflow-wrap: anywhere;
    }

    .aurum-profile-link:hover {
      border-color: var(--color-gold);
      color: var(--color-gold);
    }

    .aurum-profile-tag {
      color: var(--color-gold);
      background: var(--color-gold-glow);
      border-color: var(--color-border-gold);
    }

    .aurum-profile-tag.muted {
      color: var(--color-text-muted);
      background: var(--color-surface-2);
    }

    .aurum-portfolio-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 18px;
    }

    .aurum-project-card {
      min-width: 0;
      overflow: hidden;
      border: 1px solid var(--color-border);
      border-radius: 14px;
      background: var(--color-surface-2);
    }

    .aurum-project-cover {
      height: 190px;
      overflow: hidden;
      background: linear-gradient(135deg, #292216, #15120e);
    }

    .aurum-project-cover img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    .project-placeholder {
      display: grid;
      place-items: center;
      color: var(--color-gold-dim);
      letter-spacing: .2em;
    }

    .aurum-project-content {
      padding: 20px;
    }

    .aurum-project-content h4 {
      font-size: 18px;
      margin: 0 0 10px;
    }

    .aurum-project-content p {
      color: var(--color-text-muted);
      font-size: 14px;
      line-height: 1.7;
      overflow-wrap: anywhere;
    }

    .aurum-project-technologies {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      margin: 14px 0;
    }

    .aurum-project-technologies span {
      font-size: 11px;
      color: var(--color-text-muted);
      padding: 6px 9px;
      background: var(--color-surface);
      border-radius: 20px;
    }

    .aurum-project-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      margin-top: 18px;
    }

    .aurum-project-actions a {
      color: var(--color-gold);
      font-size: 13px;
    }

    .aurum-profile-empty {
      padding: 38px 20px;
      text-align: center;
      border: 1px dashed var(--color-border);
      border-radius: 14px;
    }

    .aurum-profile-empty .empty-symbol {
      color: var(--color-gold);
      font-size: 30px;
    }

    .aurum-profile-empty p,
    .profile-muted {
      color: var(--color-text-muted);
      line-height: 1.7;
    }

    .aurum-profile-side-card {
      display: grid;
      gap: 18px;
    }

    .aurum-profile-stat {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--color-border);
    }

    .aurum-profile-stat:last-child {
      border-bottom: 0;
      padding-bottom: 0;
    }

    .aurum-profile-stat strong {
      color: var(--color-gold);
      font-size: 17px;
    }

    .aurum-profile-stat span {
      color: var(--color-text-muted);
      font-size: 13px;
      text-align: right;
    }

    .aurum-profile-connection-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }

    .aurum-profile-connection-row button {
      display: grid;
      gap: 7px;
      padding: 16px 10px;
      border: 1px solid var(--color-border);
      border-radius: 12px;
      background: var(--color-surface-2);
      color: var(--color-text-muted);
      cursor: pointer;
    }

    .aurum-profile-connection-row strong {
      color: var(--color-gold);
      font-size: 22px;
    }

    .aurum-profile-post {
      padding: 18px;
      border: 1px solid var(--color-border);
      border-radius: 12px;
      margin-bottom: 12px;
      background: var(--color-surface-2);
    }

    .aurum-profile-post p {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      line-height: 1.7;
    }

    .aurum-profile-post-media {
      display: block;
      max-width: 100%;
      max-height: 360px;
      object-fit: contain;
      border-radius: 10px;
      margin-top: 12px;
    }

    .aurum-profile-loading {
      min-height: 240px;
      display: grid;
      place-content: center;
      text-align: center;
      color: var(--color-text-muted);
    }

    .profile-loading-mark {
      font-family: var(--font-display);
      color: var(--color-gold);
      font-size: 48px;
    }

    @media (max-width: 850px) {
      .aurum-profile-layout {
        grid-template-columns: 1fr;
      }

      .aurum-profile-sidebar {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    @media (max-width: 600px) {
      .aurum-profile-page {
        gap: 18px;
      }

      .aurum-profile-identity {
        align-items: flex-start;
        flex-direction: column;
        gap: 14px;
        padding: 0 20px;
        margin-top: -42px;
      }

      .aurum-profile-photo,
      .aurum-profile-photo-placeholder {
        width: 88px;
        height: 88px;
      }

      .aurum-profile-identity-copy {
        padding-bottom: 0;
      }

      .aurum-profile-action-row {
        padding: 22px 20px;
      }

      .aurum-profile-action-row .btn {
        flex: 1 1 100%;
      }

      .aurum-profile-sidebar {
        grid-template-columns: 1fr;
      }

      .aurum-portfolio-grid {
        grid-template-columns: 1fr;
      }

      .aurum-project-cover {
        height: 210px;
      }

      .aurum-profile-section,
      .aurum-profile-side-card {
        padding: 22px 18px;
      }
    }
  `;

  document.head.appendChild(style);
},
  close() {
  if (this.standalone) {
    history.back();
    return;
  }

  // The owner's own profile returns to the main Ledger.
  if (this.isOwner) {
    App.navigate('ledger');
    return;
  }

  const query = new URLSearchParams(location.search);

  query.delete('profile');

  const suffix = query.toString();

  history.replaceState(
    history.state,
    '',
    `${location.pathname}${suffix ? `?${suffix}` : ''}`
  );

  App.navigate(App.publicProfileReturnView || 'search');
},
  escape(value) {
    const node = document.createElement('span');
    node.textContent = value == null ? '' : String(value);
    return node.innerHTML;
  },
};

if (new URLSearchParams(location.search).has('username')) {
  window.addEventListener('DOMContentLoaded', () => {
    PublicProfilePage.open('public-profile-root', new URLSearchParams(location.search).get('username'), true);
  });
}

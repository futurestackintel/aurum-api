window.PublicProfilePage = {
  username: null,
  standalone: false,
  async open(containerId, username, standalone = false) {
    this.container = document.getElementById(containerId);
    this.username = username;
    this.standalone = standalone;
    if (!this.container) return;
    this.applyStyles();
    this.container.innerHTML = '<p class="dm-loading-text">Loading profile…</p>';
    try {
      const profile = await AURUM.ProfileAPI.getPassport(username);
      if (this.username !== username) return;
      const badges = (profile.badges || []).map(b => `<span class="badge badge-gold">${this.escape(b.badge_type)}</span>`).join(' ');
      this.container.innerHTML = `
        <section class="profile-wrap public-profile-view">
          <button class="btn btn-ghost" id="public-profile-back">← Back</button>
          <header class="profile-header">
            <div class="avatar avatar-xl">${AURUM.avatarInnerHTML(profile.avatar_url, this.escape(profile.username).charAt(0).toUpperCase())}</div>
            <div class="profile-identity"><h2 class="profile-username">${this.escape(profile.display_name || profile.username)}</h2><span>@${this.escape(profile.username)}</span>
              ${profile.verified ? '<span class="badge badge-gold">Verified</span>' : ''}</div>
          </header>
          <div class="profile-stats">
            <div class="profile-stat card card-sm"><span class="profile-stat-value">${profile.aurum_score == null ? 'Hidden' : this.escape(profile.aurum_score)}</span><span class="profile-stat-label">AURUM Score</span></div>
            <div class="profile-stat card card-sm"><span class="profile-stat-value">${profile.league == null ? 'Hidden' : `${this.escape(profile.league)} League`}</span><span class="profile-stat-label">League</span></div>
            <div class="profile-stat card card-sm"><span class="profile-stat-value">${this.escape(profile.challenge_wins ?? 0)}</span><span class="profile-stat-label">Challenge wins</span></div>
            <div class="profile-stat card card-sm"><span class="profile-stat-value">${this.escape(profile.streak ?? 0)}</span><span class="profile-stat-label">Current streak</span></div>
            <div class="profile-stat card card-sm"><span class="profile-stat-value">${this.escape(profile.total_tips_given ?? 0)}</span><span class="profile-stat-label">Tips given</span></div>
          </div>
          <section class="profile-section"><h3 class="profile-section-title">Badges</h3>${badges || '<p>No public badges.</p>'}</section>
          <div class="public-profile-actions">
            <button class="btn btn-primary" id="public-profile-follow">Follow</button>
            <button class="btn btn-primary" id="public-profile-message">Message</button>
            <a class="btn btn-outline" href="/passport/${encodeURIComponent(profile.username)}" target="_blank" rel="noopener">Wealth Passport</a>
            <a class="btn btn-ghost" href="/public-profile.html?username=${encodeURIComponent(profile.username)}" target="_blank" rel="noopener">Share profile</a>
          </div>
          <section class="profile-section" id="public-profile-social-counts"><button class="btn btn-ghost btn-sm" data-relationship-list="followers">Followers</button> <button class="btn btn-ghost btn-sm" data-relationship-list="following">Following</button></section>
          <section class="profile-section"><h3 class="profile-section-title">Public activity</h3><div id="public-profile-posts"><p>Loading posts…</p></div></section>
        </section>`;
      this.container.querySelector('#public-profile-back')?.addEventListener('click', () => this.close());
      this.container.querySelector('#public-profile-message')?.addEventListener('click', () => this.startMessage(profile));
      const followButton = this.container.querySelector('#public-profile-follow');
      try {
        const relationship = await AURUM.ProfileAPI.getRelationship(username);
        if (this.username !== username) return;
        this.renderRelationship(relationship);
        if (relationship.is_self) followButton?.remove();
        else this.setFollowButton(!!relationship.following);
      } catch (_) { followButton?.remove(); }
      followButton?.addEventListener('click', async () => {
        followButton.disabled = true;
        try {
          const updated = followButton.dataset.following === 'true'
            ? await AURUM.ProfileAPI.unfollow(username)
            : await AURUM.ProfileAPI.follow(username);
          this.setFollowButton(updated.following);
          this.renderRelationship(updated);
        } catch (error) { AURUM.showToast(error.message || 'Could not update follow.', 'error'); }
        finally { followButton.disabled = false; }
      });
      this.container.querySelectorAll('[data-relationship-list]').forEach(button => button.addEventListener('click', () => this.showRelationshipList(button.dataset.relationshipList)));
      if (window.App?.pendingProfileMessage?.toLowerCase() === profile.username.toLowerCase()) {
        window.App.pendingProfileMessage = null;
        await this.startMessage(profile);
        return;
      }
      try {
        const { posts } = await AURUM.ProfileAPI.getPublicPosts(username);
        if (this.username !== username) return;
        const postsEl = this.container.querySelector('#public-profile-posts');
        postsEl.innerHTML = posts?.length ? posts.map(post => this.postHTML(post)).join('') : '<p>No public posts yet.</p>';
      } catch (_) {
        const postsEl = this.container.querySelector('#public-profile-posts');
        if (postsEl) postsEl.innerHTML = '<p>Public activity could not be loaded.</p>';
      }
    } catch (error) {
      if (this.username !== username) return;
      const needsSignIn = /sign in/i.test(error.message || '');
      const signInUrl = `/app.html?profile=${encodeURIComponent(username)}`;
      this.container.innerHTML = `<section class="profile-wrap"><button class="btn btn-ghost" id="public-profile-back">← Back</button><div class="empty-state"><h3>Profile unavailable</h3><p>${this.escape(error.message || 'This profile cannot be viewed.')}</p>${needsSignIn ? `<a class="btn btn-primary" href="${signInUrl}">Sign in to AURUM</a>` : ''}</div></section>`;
      this.container.querySelector('#public-profile-back')?.addEventListener('click', () => this.close());
    }
  },
    setFollowButton(following) {
    const button = this.container?.querySelector('#public-profile-follow');
    if (!button) return;

    button.dataset.following = String(!!following);
    button.textContent = following ? 'Following' : 'Follow';

    button.classList.toggle('btn-primary', !following);
    button.classList.toggle('btn-outline', !!following);

    button.setAttribute('aria-pressed', String(!!following));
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
          user.avatar_url,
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
      let avatar = profile.avatar_url;
      if (!userId) {
        const search = await SearchAPI.search(profile.username);
        const user = search.users?.find(u => u.username === profile.username);
        userId = user?.id;
        avatar = avatar || user?.avatar_url;
      }
      if (!userId) throw new Error('This user is not available to message.');
      const { channel_id } = await AURUM.DmAPI.getOrCreateChannel(userId);
      App.navigate('messages');
      window.DmPage?.openThread(channel_id, profile.username, avatar);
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
    style.textContent = `.public-profile-view{display:grid;gap:20px;padding:var(--space-4)}.public-profile-view .profile-header{display:flex;align-items:center;gap:16px}.public-profile-view .profile-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:12px}.public-profile-view .profile-stat{padding:14px}.public-profile-actions{display:flex;flex-wrap:wrap;gap:12px}.public-profile-post{padding:14px;border:1px solid var(--color-border);border-radius:var(--radius-md);background:var(--color-surface)}.public-profile-post time{font-size:11px;color:var(--color-text-muted)}.public-profile-post p{white-space:pre-wrap;overflow-wrap:anywhere}.public-profile-post-media{display:block;max-width:100%;max-height:360px;object-fit:contain;border-radius:var(--radius-md);margin-top:10px}`;
    document.head.appendChild(style);
  },
  close() {
    if (this.standalone) { history.back(); return; }
    const query = new URLSearchParams(location.search);
    query.delete('profile');
    const suffix = query.toString();
    history.replaceState(history.state, '', `${location.pathname}${suffix ? `?${suffix}` : ''}`);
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

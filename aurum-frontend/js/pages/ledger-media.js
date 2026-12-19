/* ============================================================
   AURUM — LEDGER MEDIA STUDIO
   Private authenticated uploads, previews and attachment state.
============================================================ */

window.LedgerMediaStudio = {

items: [],
onChange: null,

// Tracks uploaded assets whose deletion needs retrying.
orphanedAssetIds: new Set(),
	ORPHAN_STORAGE_KEY: 'aurum_ledger_media_cleanup_v1',

persistOrphanedAssets() {
  try {
    localStorage.setItem(
      this.ORPHAN_STORAGE_KEY,
      JSON.stringify([...this.orphanedAssetIds])
    );
  } catch (error) {
    console.warn(
      '[Ledger Media] Could not persist cleanup queue:',
      error.message
    );
  }
},

restoreOrphanedAssets() {
  try {
    const saved = JSON.parse(
      localStorage.getItem(this.ORPHAN_STORAGE_KEY) || '[]'
    );

    if (!Array.isArray(saved)) return;

    saved
      .filter(id => typeof id === 'string' && id.length <= 100)
      .forEach(id => this.orphanedAssetIds.add(id));

  } catch (_) {
    this.orphanedAssetIds.clear();
  }
},

  maxImages: 4,
  maxImageBytes: 8 * 1024 * 1024,
  maxVideoBytes: 40 * 1024 * 1024,

  create(onChange) {
    this.clear(false);
this.onChange = onChange;

this.restoreOrphanedAssets();
this.retryOrphanedAssets();
    return this;
  },

  addFiles(fileList) {
    const files = Array.from(fileList || []);

    for (const file of files) {
      const isImage = [
        'image/jpeg',
        'image/png',
        'image/webp'
      ].includes(file.type);

      const isVideo = [
        'video/mp4',
        'video/webm'
      ].includes(file.type);

      if (!isImage && !isVideo) {
        throw new Error(
          'Supported formats: JPEG, PNG, WebP, MP4 and WebM.'
        );
      }

      if (isImage && file.size > this.maxImageBytes) {
        throw new Error('Each image must be 8 MB or smaller.');
      }

      if (isVideo && file.size > this.maxVideoBytes) {
        throw new Error('Videos must be 40 MB or smaller.');
      }

      if (!file.size) {
        throw new Error('This file is empty.');
      }

      const currentVideo = this.items.some(
        item => item.type === 'video'
      );

      const currentImages = this.items.filter(
        item => item.type === 'image'
      ).length;

      if (isVideo && this.items.length) {
        throw new Error('A video must be attached on its own.');
      }

      if (isImage && currentVideo) {
        throw new Error('Images and videos cannot be mixed.');
      }

      if (isImage && currentImages >= this.maxImages) {
        throw new Error('You can attach up to four images.');
      }

      this.items.push({
        file,
        type: isImage ? 'image' : 'video',
        url: URL.createObjectURL(file),
        asset: null,
        progress: 0,
        status: 'selected',
        error: null
      });
    }

    this.notify();
  },

  remove(index) {
  const item = this.items[index];

  if (!item || item.status === 'uploading') return;

  const assetId = item.asset?.id || null;

  if (item.url) {
    URL.revokeObjectURL(item.url);
  }

  this.items.splice(index, 1);

  this.notify();

  if (assetId) {
    this.deletePendingAsset(assetId);
  }
},

async deletePendingAsset(assetId) {
  if (!assetId) return;

  this.orphanedAssetIds.add(assetId);
	this.persistOrphanedAssets();

  try {
    await AURUM.LedgerMediaAPI.remove(assetId);

    this.orphanedAssetIds.delete(assetId);
	  this.persistOrphanedAssets();

  } catch (error) {
    console.warn(
      '[Ledger Media] Asset deletion queued for retry:',
      error.message
    );
  }
},
	async retryOrphanedAssets() {
  this.restoreOrphanedAssets();

  for (const id of [...this.orphanedAssetIds]) {
    try {
      await AURUM.LedgerMediaAPI.remove(id);

      this.orphanedAssetIds.delete(id);
      this.persistOrphanedAssets();

    } catch (error) {
      console.warn(
        '[Ledger Media] Cleanup retry failed:',
        error.message
      );
    }
  }
},
	
  move(index, direction) {
    const target = index + direction;

    if (
      target < 0 ||
      target >= this.items.length
    ) return;

    const [item] = this.items.splice(index, 1);

    this.items.splice(target, 0, item);

    this.notify();
  },

  async uploadAll(onProgress) {
    const uploaded = [];

    for (let index = 0; index < this.items.length; index++) {
      const item = this.items[index];

      if (item.asset) {
        uploaded.push(item.asset.id);
        continue;
      }

      item.status = 'uploading';
      item.progress = 0;
      item.error = null;

      this.notify();

      try {
        const result = await AURUM.LedgerMediaAPI.upload(
          item.file,
          progress => {
            item.progress = progress;

            if (onProgress) {
              onProgress(index, progress);
            }

            this.notify();
          }
        );

        item.asset = result.asset;
        item.status = 'uploaded';
        item.progress = 100;

        uploaded.push(result.asset.id);

      } catch (error) {
        item.status = 'error';
        item.error = error.message;

        this.notify();

        throw error;
      }

      this.notify();
    }

    return uploaded;
  },

  async cleanup() {
  const pending = new Set(this.orphanedAssetIds);

  this.items.forEach(item => {
    if (item.asset?.id) {
      pending.add(item.asset.id);
    }
  });

  for (const id of pending) {
    try {
      await AURUM.LedgerMediaAPI.remove(id);

      this.orphanedAssetIds.delete(id);

        } catch (error) {
      this.orphanedAssetIds.add(id);
      this.persistOrphanedAssets();

      console.warn(
        '[Ledger Media] Pending cleanup failed:',
        error.message
      );
    }
  }
this.persistOrphanedAssets();
  this.clear();
},
  clear(notify = true) {
    this.items.forEach(item => {
      if (item.url) {
        URL.revokeObjectURL(item.url);
      }
    });

    this.items = [];

    if (notify) {
      this.notify();
    }
  },

  notify() {
    if (typeof this.onChange === 'function') {
      this.onChange(this.items);
    }
  },

  get mediaIds() {
    return this.items
      .filter(item => item.asset?.id)
      .map(item => item.asset.id);
  },

  get hasUploads() {
    return this.items.some(item => item.asset?.id);
  },

};

/* ============================================================
   PUBLISHED LEDGER MEDIA RENDERER

   Securely retrieves private media through authenticated API
   requests, identifies its actual MIME type and creates
   temporary object URLs for browser rendering.
============================================================ */

Object.assign(window.LedgerMediaStudio, {

    renderedUrls: new Map(),

  mediaObserver: null,
  loadObserver: null,
  observedMediaNodes: new Set(),

  mediaLoadSequence: 0,

  initRenderer() {
    if (!this.mediaObserver) {
      this.mediaObserver = new MutationObserver(() => {
        this.releaseDetachedMedia();
      });

      this.mediaObserver.observe(document.body, {
        childList: true,
        subtree: true,
      });
    }

    if (
      !this.loadObserver &&
      'IntersectionObserver' in window
    ) {
      this.loadObserver = new IntersectionObserver(
        entries => {
          entries.forEach(entry => {
            if (!entry.isIntersecting) return;

            const node = entry.target;

            this.loadObserver.unobserve(node);
            this.observedMediaNodes.delete(node);

            this.loadProtectedElement(node);
          });
        },
        {
          root: null,
          rootMargin: '350px 0px',
          threshold: 0.01,
        }
      );
    }
  },

  parsePostMedia(post) {
    let source = post?.media_urls || post?.media_url || [];

    if (typeof source === 'string') {
      try {
        const parsed = JSON.parse(source);

        source = Array.isArray(parsed)
          ? parsed
          : [source];

      } catch (_) {
        source = [source];
      }
    }

    if (!Array.isArray(source)) {
      source = [];
    }

    return source
      .filter(value => typeof value === 'string')
      .map(value => value.trim())
      .filter(Boolean)
      .slice(0, 4)
      .map(value => {
        try {
          const url = new URL(
            value,
            window.location.origin
          );

          if (
            url.protocol !== 'https:' &&
            url.protocol !== 'http:'
          ) {
            return null;
          }

          return {
            url: url.href,
            protected:
              url.pathname.startsWith('/api/media/'),
          };

        } catch (_) {
          return null;
        }
      })
      .filter(Boolean);
  },

  releaseElement(element) {
    const record = this.renderedUrls.get(element);

    if (!record) return;

    if (record.url) {
      URL.revokeObjectURL(record.url);
    }

    this.renderedUrls.delete(element);
  },

    releaseDetachedMedia() {
    for (const node of this.observedMediaNodes) {
      if (!node.isConnected) {
        this.loadObserver?.unobserve(node);
        this.observedMediaNodes.delete(node);
      }
    }

    for (const [element] of this.renderedUrls) {
      if (!element.isConnected) {
        this.releaseElement(element);
      }
    }
  },

  async hydrate(root = document) {
    if (!root) return;

    this.initRenderer();

    const nodes = [];

    if (root.matches?.('[data-protected-media]')) {
      nodes.push(root);
    }

    root.querySelectorAll?.('[data-protected-media]')
      .forEach(node => nodes.push(node));

    for (const node of nodes) {
      if (
        node.dataset.mediaLoading === 'true' ||
        node.dataset.mediaLoaded === 'true' ||
        node.dataset.mediaObserved === 'true'
      ) {
        continue;
      }

      if (this.loadObserver) {
        node.dataset.mediaObserved = 'true';

        this.observedMediaNodes.add(node);

        this.loadObserver.observe(node);

      } else {
        this.loadProtectedElement(node);
      }
    }
  },

  async loadProtectedElement(node) {
    if (
      !node ||
      node.dataset.mediaLoading === 'true' ||
      node.dataset.mediaLoaded === 'true'
    ) {
      return;
    }

    const mediaUrl = node.dataset.mediaUrl;

    if (!mediaUrl) return;

    node.dataset.mediaLoading = 'true';

    const sequence = ++this.mediaLoadSequence;

    node.dataset.mediaSequence = String(sequence);

    try {
      const result = await AURUM.LedgerMediaAPI.fetchMedia(
        mediaUrl
      );

      if (
        !node.isConnected ||
        node.dataset.mediaSequence !== String(sequence)
      ) {
        return;
      }

      const contentType = String(
        result.contentType || result.blob.type || ''
      ).toLowerCase();

      const isImage = [
        'image/jpeg',
        'image/png',
        'image/webp'
      ].includes(contentType);

      const isVideo = [
        'video/mp4',
        'video/webm'
      ].includes(contentType);

      if (!isImage && !isVideo) {
        throw new Error('Unsupported media format.');
      }

      const objectUrl = URL.createObjectURL(result.blob);

      const element = isVideo
        ? document.createElement('video')
        : document.createElement('img');

      element.className = isVideo
        ? 'post-media post-video'
        : 'post-media post-image';

      if (isVideo) {
        element.controls = true;
        element.playsInline = true;
        element.preload = 'metadata';
        element.setAttribute(
          'aria-label',
          'Published video'
        );
      } else {
        element.alt = node.dataset.mediaAlt || 'Post attachment';
        element.loading = 'lazy';
        element.decoding = 'async';
      }

      element.src = objectUrl;

      this.renderedUrls.set(element, {
        url: objectUrl,
        type: contentType,
      });

      node.replaceChildren(element);

      node.classList.add('is-loaded');

      node.dataset.mediaLoaded = 'true';

      node.dataset.mediaLoading = 'false';

        } catch (error) {
      if (!node.isConnected) return;

      node.dataset.mediaLoading = 'false';
      node.dataset.mediaObserved = 'false';
      node.dataset.mediaLoaded = 'false';

      node.classList.add('is-unavailable');

      node.innerHTML = `
        <div class="post-media-unavailable">
          <span>✦</span>
          <strong>Media unavailable</strong>
          <small>
            This attachment could not be loaded.
          </small>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            data-retry-protected-media
          >
            Try again
          </button>
        </div>
      `;

      node.querySelector(
        '[data-retry-protected-media]'
      )?.addEventListener('click', () => {
        node.classList.remove('is-unavailable');
        node.dataset.mediaObserved = 'false';
        node.dataset.mediaLoaded = 'false';

        node.innerHTML = `
          <div class="post-media-loader">
            <span></span>
            <small>Loading media</small>
          </div>
        `;

        this.loadProtectedElement(node);
      });

      console.warn(
        '[AURUM Ledger] Protected media failed:',
        error.message
      );
    }
      node.dataset.mediaLoading = 'false';

      node.classList.add('is-unavailable');

      node.innerHTML = `
        <div class="post-media-unavailable">
          <span>✦</span>
          <strong>Media unavailable</strong>
          <small>
            This attachment could not be loaded.
          </small>
        </div>
      `;

      console.warn(
        '[AURUM Ledger] Protected media failed:',
        error.message
      );
    }
  },

});

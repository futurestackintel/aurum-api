/* ============================================================
   AURUM — LEDGER MEDIA STUDIO
   Private authenticated uploads, previews and attachment state.
============================================================ */

window.LedgerMediaStudio = {

  items: [],
  onChange: null,

  maxImages: 4,
  maxImageBytes: 8 * 1024 * 1024,
  maxVideoBytes: 40 * 1024 * 1024,

  create(onChange) {
    this.clear(false);
    this.onChange = onChange;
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
    if (!item) return;

    if (item.url) {
      URL.revokeObjectURL(item.url);
    }

    this.items.splice(index, 1);

    this.notify();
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
    const pending = this.items
      .filter(item => item.asset?.id)
      .map(item => item.asset.id);

    for (const id of pending) {
      try {
        await AURUM.LedgerMediaAPI.remove(id);
      } catch (error) {
        console.warn(
          '[Ledger Media] Pending cleanup failed:',
          error.message
        );
      }
    }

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

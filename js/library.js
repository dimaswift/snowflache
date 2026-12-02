/*
 * The library: flakes the user saved, kept in this browser's local storage.
 *
 * An entry is a flake's code (see flake.js), a small picture and the time it
 * was saved. Nothing leaves the browser.
 */
(function (root) {
  'use strict';

  const KEY = 'snowflake.library';
  const $ = (id) => document.getElementById(id);

  function read() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(v) ? v.filter((e) => e && typeof e.code === 'string') : [];
    } catch (err) {
      return [];
    }
  }

  // Throws when the browser's storage is full or switched off.
  function write(items) {
    localStorage.setItem(KEY, JSON.stringify(items));
  }

  const Library = {
    // Newest first.
    list: read,

    count() {
      return read().length;
    },

    // Saves a flake. One that is already there moves to the front with the new picture.
    add(entry) {
      const items = read();
      const at = items.findIndex((e) => e.code === entry.code);
      if (at >= 0) items.splice(at, 1);
      items.unshift({ code: entry.code, thumb: entry.thumb, name: entry.name, t: Date.now() });
      write(items);
      return { count: items.length, already: at >= 0 };
    },

    remove(code) {
      write(read().filter((e) => e.code !== code));
    },

    get isOpen() {
      return !$('library').hidden;
    },

    hide() {
      $('library').hidden = true;
    },

    /*
     * Shows the saved flakes over the picture.
     *   on.open(code)   the user picked a flake
     *   on.share(code)  the user asked for its link
     *   on.change()     the library changed (an entry was deleted)
     */
    show(on) {
      const host = $('lib-grid');
      const items = read();
      host.textContent = '';
      $('lib-empty').hidden = items.length > 0;
      $('lib-title').textContent = items.length ? `Library · ${items.length}` : 'Library';
      const when = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

      for (const e of items) {
        const card = document.createElement('article');
        card.className = 'card';

        const open = document.createElement('button');
        open.className = 'open';
        open.title = 'Open in the editor';
        const img = document.createElement('img');
        img.alt = 'Saved flake ' + (e.name || '');
        img.loading = 'lazy';
        if (typeof e.thumb === 'string' && e.thumb.startsWith('data:image/')) img.src = e.thumb;
        open.append(img);
        open.addEventListener('click', () => on.open(e.code));

        const foot = document.createElement('footer');
        const time = document.createElement('time');
        time.textContent = when.format(new Date(e.t || 0));
        const link = document.createElement('button');
        link.className = 'mini';
        link.textContent = 'Link';
        link.title = 'Copy a link to this flake';
        link.addEventListener('click', () => on.share(e.code));
        // Deleting takes two clicks: the first one asks.
        const del = document.createElement('button');
        del.className = 'mini';
        del.textContent = 'Delete';
        let armed = 0;
        del.addEventListener('click', () => {
          if (!armed) {
            del.textContent = 'Sure?';
            del.classList.add('danger');
            armed = setTimeout(() => {
              armed = 0;
              del.textContent = 'Delete';
              del.classList.remove('danger');
            }, 3000);
            return;
          }
          clearTimeout(armed);
          Library.remove(e.code);
          Library.show(on);
          on.change();
        });
        foot.append(time, link, del);
        card.append(open, foot);
        host.append(card);
      }
      $('library').hidden = false;
      $('lib-close').focus();
    },
  };

  root.Library = Library;
})(typeof self !== 'undefined' ? self : this);

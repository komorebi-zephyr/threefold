(function () {
  'use strict';

  var STORAGE_KEY = 'zaotai-notes:v1';
  var TABS = ['draft', 'published', 'dishes'];
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  var PROFILE = window.PROFILE || {};
  var POSTS = (Array.isArray(window.POSTS) ? window.POSTS : []).filter(function (p) {
    return p && typeof p.id === 'string' && typeof p.dish === 'string';
  });
  var byId = {};
  POSTS.forEach(function (p) { byId[p.id] = p; });

  var view = document.getElementById('view');
  var toastEl = document.getElementById('toast');
  var tabButtons = Array.prototype.slice.call(document.querySelectorAll('.tab'));

  var toastTimer = null;
  var state = loadState();

  /* ---------- 本地状态（已发布标记 + 当前 tab） ---------- */

  function loadState() {
    var fallback = { tab: 'draft', published: {}, variant: {} };
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      var out = { tab: 'draft', published: {}, variant: {} };
      if (parsed && TABS.indexOf(parsed.tab) !== -1) out.tab = parsed.tab;
      if (parsed && parsed.published && typeof parsed.published === 'object') {
        Object.keys(parsed.published).forEach(function (id) {
          if (!byId[id]) return;
          var d = parsed.published[id];
          if (typeof d === 'string' && DATE_RE.test(d)) out.published[id] = d;
        });
      }
      if (parsed && parsed.variant && typeof parsed.variant === 'object') {
        Object.keys(parsed.variant).forEach(function (id) {
          if (!byId[id] || typeof parsed.variant[id] !== 'string') return;
          var key = parsed.variant[id];
          var hit = getBodies(byId[id]).some(function (b) { return b.key === key; });
          if (hit) out.variant[id] = key;
        });
      }
      return out;
    } catch (e) {
      return fallback;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) { /* 隐私模式等场景下忽略 */ }
  }

  function markPublished(id) {
    state.published[id] = todayStr();
    saveState();
    render();
    toast('已标记为已发布');
  }

  function unpublish(id) {
    delete state.published[id];
    saveState();
    render();
    toast('已撤回到待发');
  }

  /* ---------- 工具 ---------- */

  function todayStr() {
    var d = new Date();
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function strArray(v) {
    return Array.isArray(v) ? v.filter(function (x) { return typeof x === 'string' && x.trim() !== ''; }) : [];
  }

  function getPhotos(post) {
    var list = Array.isArray(post.photos) ? post.photos.filter(function (ph) {
      return ph && typeof ph.src === 'string' && ph.src.trim() !== '';
    }) : [];
    // 附加图卡：post.shopping / post.material 上若配置了 image（含 imageTip 图注），依次排在配图最后
    [post.shopping, post.material].forEach(function (card) {
      if (!card || typeof card !== 'object') return;
      if (typeof card.image !== 'string' || !card.image.trim()) return;
      list.push({
        src: card.image.trim(),
        tip: typeof card.imageTip === 'string' ? card.imageTip.trim() : ''
      });
    });
    return list;
  }

  function toCount(v) {
    var n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  }

  function fmtNum(n) {
    if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
    return String(n);
  }

  function fmtOrDash(n) {
    return n == null ? '—' : fmtNum(n);
  }

  function el(tag, props) {
    var node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v == null || v === false) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k.indexOf('on') === 0) node.addEventListener(k.slice(2).toLowerCase(), v);
        else node.setAttribute(k, v === true ? '' : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) appendChild(node, arguments[i]);
    return node;
  }

  function appendChild(node, child) {
    if (child == null || child === false) return;
    if (Array.isArray(child)) {
      child.forEach(function (c) { appendChild(node, c); });
      return;
    }
    node.appendChild(typeof child === 'string' || typeof child === 'number'
      ? document.createTextNode(String(child))
      : child);
  }

  function emptyState(emoji, text) {
    return el('div', { class: 'empty' }, el('span', { class: 'emoji', text: emoji }), text);
  }

  /* ---------- 复制与提示 ---------- */

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1600);
  }

  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    if (!ok) throw new Error('copy failed');
  }

  function copyText(text, okMsg) {
    var done = function () { toast(okMsg || '已复制'); };
    var fallback = function () {
      try { legacyCopy(text); done(); } catch (e) { toast('复制失败，请长按手动复制'); }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(fallback);
    } else {
      fallback();
    }
  }

  /* ---------- 下载配图 ---------- */

  function photoExt(src) {
    var m = /\.(jpe?g|png|webp|gif)(?:[?#]|$)/i.exec(src || '');
    return m ? m[1].toLowerCase() : 'jpg';
  }

  function downloadPhotos(post) {
    var photos = getPhotos(post);
    if (!photos.length) return;
    var dish = (typeof post.dish === 'string' && post.dish.trim()) || '配图';
    photos.forEach(function (ph, i) {
      var a = document.createElement('a');
      a.href = ph.src;
      a.download = dish + '-' + (i + 1) + '.' + photoExt(ph.src);
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
    });
    toast(photos.length > 1 ? '开始下载 ' + photos.length + ' 张图片' : '开始下载图片');
  }

  /* ---------- 正文风格备选 ---------- */

  function getBodies(post) {
    var list = [];
    if (Array.isArray(post.bodies)) {
      post.bodies.forEach(function (b, i) {
        if (!b || typeof b.text !== 'string' || !b.text.trim()) return;
        list.push({
          key: typeof b.key === 'string' && b.key.trim() ? b.key.trim() : String(i + 1),
          name: typeof b.name === 'string' && b.name.trim() ? b.name.trim() : '风格 ' + (i + 1),
          text: b.text.trim()
        });
      });
    }
    if (!list.length && typeof post.body === 'string' && post.body.trim()) {
      list.push({ key: 'A', name: '正文', text: post.body.trim() });
    }
    return list;
  }

  function getActiveBody(post, bodies) {
    var key = state.variant && state.variant[post.id];
    var hit = null;
    bodies.forEach(function (b) { if (b.key === key) hit = b; });
    return hit || bodies[0] || null;
  }

  function setVariant(post, key) {
    if (!state.variant) state.variant = {};
    state.variant[post.id] = key;
    saveState();
  }

  function bodyLen(text) {
    return text.replace(/\n/g, '').length;
  }

  function buildCopyText(post) {
    var titles = strArray(post.titles);
    var tags = strArray(post.tags);
    var active = getActiveBody(post, getBodies(post));
    var parts = [];
    if (titles.length) parts.push(titles[0]);
    if (active) parts.push(active.text);
    if (tags.length) parts.push(tags.join(' '));
    return parts.join('\n\n');
  }

  /* ---------- 图片与大图预览 ---------- */

  var lightboxEl = null;
  var lightboxKeyHandler = null;

  function closeLightbox() {
    if (lightboxEl) {
      lightboxEl.remove();
      lightboxEl = null;
    }
    if (lightboxKeyHandler) {
      document.removeEventListener('keydown', lightboxKeyHandler);
      lightboxKeyHandler = null;
    }
    document.body.classList.remove('no-scroll');
  }

  function openLightbox(photo) {
    closeLightbox();
    var img = el('img', { src: photo.src, alt: photo.tip || '' });
    var box = el('div', {
      class: 'lightbox',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': '图片预览',
      onclick: closeLightbox
    },
      el('button', { class: 'lightbox-close', type: 'button', 'aria-label': '关闭' }, '×'),
      el('div', { class: 'lightbox-inner' },
        img,
        photo.tip ? el('p', { class: 'lightbox-tip', text: photo.tip }) : null
      )
    );
    img.addEventListener('error', function () {
      img.replaceWith(el('div', { class: 'lightbox-fail', text: '图片未找到：' + photo.src }));
    });
    document.body.appendChild(box);
    document.body.classList.add('no-scroll');
    lightboxEl = box;
    lightboxKeyHandler = function (e) { if (e.key === 'Escape') closeLightbox(); };
    document.addEventListener('keydown', lightboxKeyHandler);
  }

  function renderGallery(photos) {
    var shots = photos.map(function (ph, i) {
      var img = el('img', {
        src: ph.src,
        alt: ph.tip || ('配图 ' + (i + 1)),
        loading: i === 0 ? 'eager' : 'lazy'
      });
      /* 不用 <button> 包裹图片：iOS/安卓在按钮内长按图片不会弹出「保存图片」，改用 div + role=button */
      var failed = false;
      var shot = el('div', {
        class: 'shot',
        role: 'button',
        tabindex: '0',
        'aria-label': (i === 0 ? '封面图：' : '第 ' + (i + 1) + ' 张：') + (ph.tip || '查看大图')
      }, img, i === 0 ? el('span', { class: 'shot-cover', text: '封面' }) : null);
      shot.addEventListener('click', function () {
        if (!failed) openLightbox(ph);
      });
      shot.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
          e.preventDefault();
          if (!failed) openLightbox(ph);
        }
      });
      img.addEventListener('error', function () {
        failed = true;
        shot.classList.add('shot-fail');
        shot.textContent = '图片未找到';
        shot.removeAttribute('role');
        shot.removeAttribute('tabindex');
        shot.setAttribute('aria-disabled', 'true');
      });
      return shot;
    });

    var track = el('div', { class: 'gallery' }, shots);
    if (photos.length <= 1) return el('div', { class: 'gallery-wrap' }, el('div', { class: 'gallery-stage' }, track));

    var current = 0;
    var counter = el('span', { class: 'gallery-count', text: '1 / ' + photos.length });
    var prevBtn = el('button', { class: 'gallery-arrow prev', type: 'button', 'aria-label': '上一张', onclick: function () { goTo(current - 1); } }, '‹');
    var nextBtn = el('button', { class: 'gallery-arrow next', type: 'button', 'aria-label': '下一张', onclick: function () { goTo(current + 1); } }, '›');
    var dots = photos.map(function (ph, i) {
      return el('button', {
        class: 'gallery-dot',
        type: 'button',
        'aria-label': '查看第 ' + (i + 1) + ' 张',
        onclick: function () { goTo(i); }
      });
    });

    function sync() {
      var w = track.clientWidth;
      var idx = w ? Math.round(track.scrollLeft / w) : 0;
      idx = Math.max(0, Math.min(photos.length - 1, idx));
      current = idx;
      counter.textContent = (idx + 1) + ' / ' + photos.length;
      dots.forEach(function (d, i) {
        d.classList.toggle('active', i === idx);
        d.setAttribute('aria-current', i === idx ? 'true' : 'false');
      });
      prevBtn.disabled = idx === 0;
      nextBtn.disabled = idx === photos.length - 1;
    }

    function goTo(i, instant) {
      var target = Math.max(0, Math.min(photos.length - 1, i));
      if (!track.clientWidth) return;
      if (typeof track.scrollTo === 'function') {
        track.scrollTo({ left: target * track.clientWidth, behavior: instant ? 'auto' : 'smooth' });
      } else {
        track.scrollLeft = target * track.clientWidth;
      }
      sync();
    }

    var raf = window.requestAnimationFrame ? window.requestAnimationFrame.bind(window) : function (fn) { return setTimeout(fn, 16); };
    var ticking = false;
    track.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      raf(function () { ticking = false; sync(); });
    });

    function onResize() {
      if (!document.body.contains(track)) {
        window.removeEventListener('resize', onResize);
        return;
      }
      if (track.clientWidth) track.scrollLeft = current * track.clientWidth;
      sync();
    }
    window.addEventListener('resize', onResize);
    sync();

    return el('div', { class: 'gallery-wrap' },
      el('div', { class: 'gallery-stage' }, track, prevBtn, nextBtn),
      el('div', { class: 'gallery-dots' }, dots, counter)
    );
  }

  function renderThumb(photos) {
    if (!photos.length) return null;
    var img = el('img', { class: 'thumb', src: photos[0].src, alt: photos[0].tip || '', loading: 'lazy' });
    img.addEventListener('error', function () { img.remove(); });
    return img;
  }

  /* ---------- 渲染：待发 ---------- */

  function fieldLabel(text, actionButton) {
    return el('div', { class: 'field-head' },
      el('span', { class: 'field-label', text: text }),
      actionButton
    );
  }

  function renderDraftCard(post) {
    var titles = strArray(post.titles);
    var bodies = getBodies(post);
    var tags = strArray(post.tags);
    var photos = getPhotos(post);

    var chips = [];
    if (typeof post.category === 'string' && post.category) {
      chips.push(el('span', { class: 'chip chip-cat', text: post.category }));
    }
    if (post.demo) chips.push(el('span', { class: 'chip chip-demo', text: '示例' }));

    var children = [];
    if (photos.length) children.push(renderGallery(photos));
    children.push(el('div', { class: 'post-head' },
      el('div', { class: 'post-title-row' }, el('h2', { text: post.dish }), chips)
    ));

    if (titles.length) {
      children.push(el('section', { class: 'field' },
        fieldLabel('标题备选'),
        el('ul', { class: 'titles' }, titles.map(function (t) {
          return el('li', { class: 'title-row' },
            el('span', { class: 'title-text', text: t }),
            el('button', {
              class: 'btn btn-soft',
              type: 'button',
              onclick: function () { copyText(t, '标题已复制'); }
            }, '复制')
          );
        }))
      ));
    }

    if (bodies.length) {
      var activeBody = getActiveBody(post, bodies);
      var blocks = [];
      var copyAllBtn = el('button', {
        class: 'btn',
        type: 'button',
        onclick: function () { copyText(buildCopyText(post), '全文已复制'); }
      }, '复制全文');

      var single = bodies.length === 1;

      function syncVariant() {
        var now = getActiveBody(post, bodies);
        blocks.forEach(function (v) {
          var on = now && v.key === now.key;
          v.node.classList.toggle('active', on);
          v.pill.setAttribute('aria-pressed', on ? 'true' : 'false');
          v.cur.hidden = single || !on;
        });
        copyAllBtn.textContent = single ? '复制全文' : '复制全文 · ' + (now ? now.key : '') + ' 版';
      }

      bodies.forEach(function (b) {
        var pill = single
          ? el('span', { class: 'variant-pill is-static', 'aria-pressed': 'true' },
            el('b', { text: b.key }), el('span', { text: b.name }))
          : el('button', {
            class: 'variant-pill',
            type: 'button',
            'aria-pressed': 'false',
            title: '点一下，把这一版设为「复制全文」使用的正文',
            onclick: function () {
              setVariant(post, b.key);
              syncVariant();
              toast('「复制全文」改用 ' + b.key + ' 版');
            }
          }, el('b', { text: b.key }), el('span', { text: b.name }));

        var cur = el('span', { class: 'variant-cur', text: '当前', hidden: true });

        var node = el('div', { class: 'body-variant' },
          el('div', { class: 'variant-head' },
            pill,
            cur,
            el('span', { class: 'variant-count', text: bodyLen(b.text) + ' 字' }),
            el('span', { class: 'variant-spacer' }),
            el('button', {
              class: 'btn btn-soft',
              type: 'button',
              onclick: function () { copyText(b.text, single ? '正文已复制' : b.key + ' 版正文已复制'); }
            }, '复制正文')
          ),
          el('div', { class: 'body-text', text: b.text })
        );

        blocks.push({ key: b.key, node: node, pill: pill, cur: cur });
      });

      syncVariant();

      children.push(el('section', { class: 'field' },
        fieldLabel('正文', copyAllBtn),
        single ? null : el('p', { class: 'variant-hint', text: '共 ' + bodies.length + ' 种风格；点风格名可切换「复制全文」用哪一版' }),
        el('div', { class: 'body-variants' }, blocks.map(function (v) { return v.node; }))
      ));
    }

    if (tags.length) {
      children.push(el('section', { class: 'field' },
        fieldLabel('话题标签', el('button', {
          class: 'btn',
          type: 'button',
          onclick: function () { copyText(tags.join(' '), '标签已复制'); }
        }, '复制标签')),
        el('div', { class: 'tags' }, tags.map(function (t) {
          return el('span', { class: 'tag', text: t });
        }))
      ));
    }

    var actions = [];
    if (titles.length || bodies.length || tags.length) {
      actions.push(el('button', {
        class: 'btn',
        type: 'button',
        onclick: function () { copyText(buildCopyText(post), '全文已复制'); }
      }, '复制全文'));
    }
    if (photos.length) {
      actions.push(el('button', {
        class: 'btn',
        type: 'button',
        onclick: function () { downloadPhotos(post); }
      }, '下载图片'));
    }
    actions.push(el('span', { class: 'spacer' }));
    actions.push(el('button', {
      class: 'btn btn-primary',
      type: 'button',
      onclick: function () { markPublished(post.id); }
    }, '标记已发布'));
    children.push(el('div', { class: 'post-actions' }, actions));

    return el('article', { class: 'card post-card' }, children);
  }

  function renderDrafts(viewEl, list) {
    if (!list.length) {
      viewEl.appendChild(emptyState('🍳', '待发是空的 —— 把素材发给我，我来生成下一道菜的文案。'));
      return;
    }
    list.slice().reverse().forEach(function (p) {
      viewEl.appendChild(renderDraftCard(p));
    });
  }

  /* ---------- 渲染：已发 ---------- */

  function renderPublishedCard(post, publishedAt) {
    var titles = strArray(post.titles);
    var tags = strArray(post.tags);
    var photos = getPhotos(post);
    var stats = post.stats && typeof post.stats === 'object' ? post.stats : null;
    var review = typeof post.review === 'string' ? post.review.trim() : '';

    var chips = [];
    if (typeof post.category === 'string' && post.category) {
      chips.push(el('span', { class: 'chip chip-cat', text: post.category }));
    }
    chips.push(el('span', { class: 'chip chip-done', text: '已发布' }));

    var metaText = publishedAt + ' 发布' + (titles.length ? ' · 「' + titles[0] + '」' : '');

    var children = [
      el('div', { class: 'card-head-row' },
        renderThumb(getPhotos(post)),
        el('div', { class: 'card-head-main' },
          el('div', { class: 'post-head' },
            el('div', { class: 'post-title-row' }, el('h2', { text: post.dish }), chips),
            el('div', { class: 'meta', text: metaText })
          )
        )
      )
    ];

    if (stats) {
      var defs = [['views', '浏览'], ['likes', '点赞'], ['saves', '收藏'], ['comments', '评论']];
      children.push(el('div', { class: 'stats' }, defs.map(function (d) {
        var n = toCount(stats[d[0]]);
        return el('div', { class: 'stat' },
          el('b', { text: n == null ? '—' : fmtNum(n) }),
          el('span', { text: d[1] })
        );
      })));
    } else {
      children.push(el('p', { class: 'pending', text: '数据待回填 —— 发出去后把浏览、点赞、收藏、评论数告诉我，我来更新。' }));
    }

    if (review) children.push(el('p', { class: 'review', text: review }));

    var actions = [
      el('button', {
        class: 'btn btn-ghost',
        type: 'button',
        onclick: function () { unpublish(post.id); }
      }, '撤回到待发'),
      el('span', { class: 'spacer' })
    ];
    if (photos.length) {
      actions.push(el('button', {
        class: 'btn',
        type: 'button',
        onclick: function () { downloadPhotos(post); }
      }, '下载图片'));
    }
    if (titles.length || getBodies(post).length || tags.length) {
      actions.push(el('button', {
        class: 'btn',
        type: 'button',
        onclick: function () { copyText(buildCopyText(post), '全文已复制'); }
      }, '复制全文'));
    }
    children.push(el('div', { class: 'post-actions' }, actions));

    return el('article', { class: 'card post-card' }, children);
  }

  function renderPublished(viewEl, list) {
    if (!list.length) {
      viewEl.appendChild(emptyState('📒', '还没有已发布的笔记，去「待发」里标记一篇吧。'));
      return;
    }

    var sorted = list.slice().sort(function (a, b) {
      return state.published[b.id].localeCompare(state.published[a.id]);
    });

    var withStats = sorted.filter(function (p) {
      return p.stats && typeof p.stats === 'object';
    });

    function avg(key) {
      var vals = withStats.map(function (p) { return toCount(p.stats[key]); })
        .filter(function (n) { return n != null; });
      if (!vals.length) return null;
      return Math.round(vals.reduce(function (s, n) { return s + n; }, 0) / vals.length);
    }

    var tiles = [
      ['已发篇数', fmtNum(sorted.length)],
      ['平均点赞', fmtOrDash(avg('likes'))],
      ['平均收藏', fmtOrDash(avg('saves'))],
      ['平均评论', fmtOrDash(avg('comments'))]
    ];
    viewEl.appendChild(el('div', { class: 'summary' }, tiles.map(function (t) {
      return el('div', { class: 'card' },
        el('b', { text: t[1] }),
        el('span', { text: t[0] })
      );
    })));

    sorted.forEach(function (p) {
      viewEl.appendChild(renderPublishedCard(p, state.published[p.id]));
    });
  }

  /* ---------- 渲染：菜品库 ---------- */

  function renderDishes(viewEl) {
    if (!POSTS.length) {
      viewEl.appendChild(emptyState('🥘', '菜品库会随着生成的笔记自动长出来。'));
      return;
    }

    if (POSTS.length > 1) {
      var counts = {};
      var order = [];
      POSTS.forEach(function (p) {
        var c = typeof p.category === 'string' && p.category ? p.category : '未分类';
        if (!counts[c]) order.push(c);
        counts[c] = (counts[c] || 0) + 1;
      });
      viewEl.appendChild(el('div', { class: 'cat-row' }, order.map(function (c) {
        return el('span', { class: 'cat-chip' }, c, el('b', { text: String(counts[c]) }));
      })));
    }

    var grid = el('div', { class: 'dish-grid' }, POSTS.slice().reverse().map(function (p) {
      var done = !!state.published[p.id];
      var material = p.material && typeof p.material === 'object' ? p.material : {};
      var ing = strArray(material.ingredients);
      var note = typeof material.note === 'string' ? material.note.trim() : '';
      var desc = note || ing.join(' / ');

      var metaParts = [];
      if (typeof p.category === 'string' && p.category) metaParts.push(p.category);
      metaParts.push(done ? '已发 ' + state.published[p.id] : '待发');

      return el('article', { class: 'card dish-card' },
        el('div', { class: 'card-head-row' },
          renderThumb(getPhotos(p)),
          el('div', { class: 'card-head-main' },
            el('div', { class: 'dish-head' },
              el('h3', { text: p.dish }),
              el('span', { class: 'chip ' + (done ? 'chip-done' : 'chip-wait'), text: done ? '已发' : '待发' })
            ),
            el('div', { class: 'meta', text: metaParts.join(' · ') })
          )
        ),
        desc ? el('p', { class: 'dish-desc', text: desc }) : null
      );
    }));
    viewEl.appendChild(grid);
  }

  /* ---------- 总渲染 ---------- */

  function setCount(id, n) {
    var node = document.getElementById(id);
    if (node) node.textContent = String(n);
  }

  function render() {
    document.getElementById('accountName').textContent = PROFILE.name || '今天开始学干饭';
    document.getElementById('accountIntro').textContent = PROFILE.intro || '事已至此，先干饭吧～';
    document.title = (PROFILE.name || '今天开始学干饭') + ' · ' + (PROFILE.intro || '事已至此，先干饭吧～');

    var drafts = POSTS.filter(function (p) { return !state.published[p.id]; });
    var dones = POSTS.filter(function (p) { return !!state.published[p.id]; });

    setCount('count-draft', drafts.length);
    setCount('count-published', dones.length);
    setCount('count-dishes', POSTS.length);

    tabButtons.forEach(function (b) {
      var active = b.getAttribute('data-tab') === state.tab;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    view.innerHTML = '';
    if (state.tab === 'published') renderPublished(view, dones);
    else if (state.tab === 'dishes') renderDishes(view);
    else renderDrafts(view, drafts);
  }

  /* ---------- 初始化 ---------- */

  tabButtons.forEach(function (b) {
    b.addEventListener('click', function () {
      var tab = b.getAttribute('data-tab');
      if (TABS.indexOf(tab) === -1 || tab === state.tab) return;
      state.tab = tab;
      saveState();
      render();
      window.scrollTo(0, 0);
    });
  });

  /* ---------- 页面访问密码（与 next-stop 同一套：本机记哈希，未解锁不渲染页面内容） ---------- */

  var ACCESS_KEY = 'zaotai-notes:unlock:v1';
  var ACCESS_HASH = 'a908cd6dbdaa9ca880554fae799c4e94bf09989da3e56550c11b2230ceeee51e'; /* 密码 sha256，改密码只换这一行 */

  function sha256(str) {
    function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
    var K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    var H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    var s = unescape(encodeURIComponent(str)), bytes = [], i;
    for (i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i));
    var n = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    var hi = Math.floor(n / 0x100000000), lo = n >>> 0;
    bytes.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255, (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
    var w = new Array(64);
    for (var off = 0; off < bytes.length; off += 64) {
      for (i = 0; i < 16; i++) w[i] = (bytes[off + i * 4] << 24) | (bytes[off + i * 4 + 1] << 16) | (bytes[off + i * 4 + 2] << 8) | bytes[off + i * 4 + 3];
      for (i = 16; i < 64; i++) w[i] = (w[i - 16] + (rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)) + w[i - 7] + (rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10))) | 0;
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (i = 0; i < 64; i++) {
        var t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        var t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    var out = '';
    for (i = 0; i < 8; i++) { var v = H[i] >>> 0; out += ('00000000' + v.toString(16)).slice(-8); }
    return out;
  }

  function startGate() {
    var gate = document.getElementById('gate');
    var form = document.getElementById('gateForm');
    var input = document.getElementById('gateInput');
    var err = document.getElementById('gateErr');

    function show() {
      if (gate) gate.hidden = true;
      document.body.classList.remove('locked');
      render();
    }

    var unlocked = false;
    try { unlocked = localStorage.getItem(ACCESS_KEY) === ACCESS_HASH; } catch (e) { /* 隐私模式等场景下当作未解锁 */ }
    if (unlocked) { show(); return; }

    document.body.classList.add('locked');
    if (gate) gate.hidden = false;
    if (!form || !input) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (sha256(input.value) === ACCESS_HASH) {
        try { localStorage.setItem(ACCESS_KEY, ACCESS_HASH); } catch (e2) {}
        if (err) err.textContent = '';
        input.value = '';
        show();
        window.scrollTo(0, 0);
        return;
      }
      if (err) err.textContent = '密码不对，再试一次';
      if (input.select) input.select();
    });
    input.focus();
  }

  startGate();
})();

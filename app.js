(() => {
  'use strict';

  /**
   * Media Bridge abstraction:
   * - In a standard mobile browser, deletes remove items from the app's Trash list only.
   * - When wrapped as a native app (e.g. Capacitor / Expo), plug in native photo library APIs here
   *   so deleting actually removes the files from iOS Photos / Android MediaStore.
   */
  const MediaBridge = {
    isNative: Boolean(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()),
    async deletePhotosFromDevice(items) {
      // Browser fallback cannot delete original files from device gallery.
      return {
        deletedFromDevice: false,
        count: items.length,
      };
    },
  };

  // App state
  const state = {
    photos: [],       // { id, name, size, lastModified, url, isObjectUrl, status: 'pending' | 'kept' | 'trashed' | 'deleted' }
    history: [],      // Stack of { photoId, prevStatus }
    sortNewest: true,
    previewId: null,
    isDragging: false,
    toastTimer: null,
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  const els = {
    photoInput: $('photoInput'),
    folderInput: $('folderInput'),

    // Screens
    homeScreen: $('homeScreen'),
    swipeScreen: $('swipeScreen'),
    trashScreen: $('trashScreen'),

    // Home
    homeTrashBtn: $('homeTrashBtn'),
    homeTrashBadge: $('homeTrashBadge'),
    continueBtn: $('continueBtn'),
    continueCount: $('continueCount'),
    startPermissionBtn: $('startPermissionBtn'),
    startPermissionLabel: $('startPermissionLabel'),
    folderBtn: $('folderBtn'),
    demoBtn: $('demoBtn'),
    heroTitle: $('heroTitle'),
    heroDesc: $('heroDesc'),
    statTotal: $('statTotal'),
    statKept: $('statKept'),
    statTrashed: $('statTrashed'),
    trashShortcutCard: $('trashShortcutCard'),
    trashCardSub: $('trashCardSub'),
    sortOrderDesc: $('sortOrderDesc'),
    sortToggleBtn: $('sortToggleBtn'),
    infoBannerBtn: $('infoBannerBtn'),

    // Swipe
    closeSwipeBtn: $('closeSwipeBtn'),
    progressText: $('progressText'),
    progressFill: $('progressFill'),
    swipeTrashQuickBtn: $('swipeTrashQuickBtn'),
    swipeTrashBadge: $('swipeTrashBadge'),
    deckArea: $('deckArea'),
    deckDone: $('deckDone'),
    doneSummary: $('doneSummary'),
    doneOpenTrashBtn: $('doneOpenTrashBtn'),
    doneHomeBtn: $('doneHomeBtn'),
    actionKeepBtn: $('actionKeepBtn'),
    actionUndoBtn: $('actionUndoBtn'),
    actionTrashBtn: $('actionTrashBtn'),

    // Trash
    trashBackBtn: $('trashBackBtn'),
    trashHeaderMeta: $('trashHeaderMeta'),
    restoreAllBtn: $('restoreAllBtn'),
    trashHeaderSpacer: $('trashHeaderSpacer'),
    trashEmpty: $('trashEmpty'),
    trashGrid: $('trashGrid'),
    trashFooter: $('trashFooter'),
    deleteAllBtn: $('deleteAllBtn'),
    deleteAllCount: $('deleteAllCount'),

    // Modals
    permissionModal: $('permissionModal'),
    confirmPermissionBtn: $('confirmPermissionBtn'),
    deleteModal: $('deleteModal'),
    deleteModalDesc: $('deleteModalDesc'),
    confirmDeleteBtn: $('confirmDeleteBtn'),
    downloadListBtn: $('downloadListBtn'),
    infoModal: $('infoModal'),
    previewModal: $('previewModal'),
    previewImg: $('previewImg'),
    previewName: $('previewName'),
    previewInfo: $('previewInfo'),
    previewRestoreBtn: $('previewRestoreBtn'),
    previewDeleteBtn: $('previewDeleteBtn'),

    // Toast
    toast: $('toast'),
  };

  // ==================== UTILS ====================
  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 Б';
    const kb = bytes / 1024;
    if (kb < 1024) return `${kb.toFixed(0)} КБ`;
    return `${(kb / 1024).toFixed(1)} МБ`;
  }

  function formatDate(ts) {
    if (!ts) return '';
    try {
      return new Intl.DateTimeFormat('kk-KZ', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(new Date(ts));
    } catch {
      return new Date(ts).toLocaleDateString();
    }
  }

  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.remove('hidden');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      els.toast.classList.add('hidden');
    }, 2200);
  }

  function openModal(id) {
    $(id).classList.remove('hidden');
  }

  function closeModal(id) {
    $(id).classList.add('hidden');
  }

  function switchScreen(target) {
    [els.homeScreen, els.swipeScreen, els.trashScreen].forEach((s) => {
      s.classList.toggle('active', s === target);
    });
  }

  function getActivePhotos() {
    return state.photos.filter((p) => p.status !== 'deleted');
  }

  function getPendingPhotos() {
    return state.photos.filter((p) => p.status === 'pending');
  }

  function getKeptPhotos() {
    return state.photos.filter((p) => p.status === 'kept');
  }

  function getTrashedPhotos() {
    return state.photos.filter((p) => p.status === 'trashed');
  }

  function sortPhotos() {
    state.photos.sort((a, b) =>
      state.sortNewest ? b.lastModified - a.lastModified : a.lastModified - b.lastModified
    );
  }

  function revokeOldObjectUrls() {
    for (const p of state.photos) {
      if (p.isObjectUrl && p.url) {
        URL.revokeObjectURL(p.url);
      }
    }
  }

  // ==================== DEMO PHOTO GENERATOR ====================
  function createDemoPhotos() {
    const samples = [
      { name: 'IMG_20261227_1840.jpg', size: 3420100, daysAgo: 0, title: 'Кешкі күн батуы', c1: '#ff6a5b', c2: '#562b7c', c3: '#1f1c2c', kind: 'sunset' },
      { name: 'SCREENSHOT_20261226.png', size: 845200, daysAgo: 1, title: 'Скриншот #412', c1: '#232946', c2: '#3f51b5', c3: '#121629', kind: 'screen' },
      { name: 'IMG_20261225_1412.jpg', size: 4180500, daysAgo: 2, title: 'Таудағы демалыс', c1: '#2193b0', c2: '#6dd5ed', c3: '#0f2027', kind: 'mountain' },
      { name: 'IMG_20261224_2035.jpg', size: 2890400, daysAgo: 3, title: 'Түнгі қала шамдары', c1: '#141e30', c2: '#5b7cff', c3: '#0a0e1a', kind: 'city' },
      { name: 'BURST_20261222_0911.jpg', size: 3150000, daysAgo: 5, title: 'Қайталанған кадр', c1: '#43cea2', c2: '#185a9d', c3: '#0e2230', kind: 'waves' },
      { name: 'IMG_20261220_1615.jpg', size: 5120000, daysAgo: 7, title: 'Көктемгі гүлдер', c1: '#ee9ca7', c2: '#ffdde1', c3: '#5a2a3b', kind: 'circles' },
      { name: 'RECEIPT_20261218.jpg', size: 1240800, daysAgo: 9, title: 'Дүкен чегі', c1: '#2c3e50', c2: '#4ca1af', c3: '#1b2631', kind: 'screen' },
      { name: 'IMG_20261215_1102.jpg', size: 3760200, daysAgo: 12, title: 'Жағажай естелігі', c1: '#f7971e', c2: '#ffd200', c3: '#2c3e50', kind: 'sunset' },
    ];

    const now = Date.now();
    return samples.map((s, idx) => {
      const canvas = document.createElement('canvas');
      canvas.width = 720;
      canvas.height = 960;
      const ctx = canvas.getContext('2d');

      const grad = ctx.createLinearGradient(0, 0, 720, 960);
      grad.addColorStop(0, s.c1);
      grad.addColorStop(0.55, s.c2);
      grad.addColorStop(1, s.c3);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 720, 960);

      if (s.kind === 'sunset') {
        ctx.beginPath();
        ctx.arc(360, 460, 150, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 240, 200, 0.72)';
        ctx.fill();
        ctx.fillStyle = 'rgba(15, 18, 30, 0.55)';
        ctx.fillRect(0, 560, 720, 400);
        for (let i = 0; i < 6; i++) {
          ctx.fillStyle = `rgba(255, 210, 150, ${0.22 - i * 0.03})`;
          ctx.fillRect(210 - i * 24, 585 + i * 28, 300 + i * 48, 8);
        }
      } else if (s.kind === 'mountain') {
        ctx.beginPath();
        ctx.arc(540, 200, 62, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(0, 760);
        ctx.lineTo(220, 390);
        ctx.lineTo(440, 760);
        ctx.closePath();
        ctx.fillStyle = 'rgba(18, 32, 47, 0.7)';
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(280, 760);
        ctx.lineTo(520, 340);
        ctx.lineTo(720, 760);
        ctx.closePath();
        ctx.fillStyle = 'rgba(10, 20, 32, 0.85)';
        ctx.fill();
        ctx.fillStyle = 'rgba(10, 20, 32, 0.9)';
        ctx.fillRect(0, 740, 720, 220);
      } else if (s.kind === 'screen') {
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.beginPath();
        ctx.roundRect(70, 120, 580, 680, 28);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        for (let i = 0; i < 9; i++) {
          ctx.fillRect(120, 190 + i * 62, i % 3 === 0 ? 320 : 460, 18);
        }
      } else if (s.kind === 'city') {
        const heights = [360, 520, 410, 600, 460, 540, 340];
        heights.forEach((h, i) => {
          const x = 40 + i * 94;
          const y = 960 - h;
          ctx.fillStyle = 'rgba(8, 12, 24, 0.82)';
          ctx.fillRect(x, y, 78, h);
          for (let r = 0; r < 10; r++) {
            for (let c = 0; c < 3; c++) {
              if ((i + r + c) % 2 === 0) {
                ctx.fillStyle = 'rgba(255, 220, 130, 0.55)';
                ctx.fillRect(x + 12 + c * 22, y + 22 + r * 32, 10, 16);
              }
            }
          }
        });
      } else if (s.kind === 'waves') {
        for (let i = 0; i < 5; i++) {
          ctx.beginPath();
          ctx.moveTo(0, 420 + i * 90);
          ctx.bezierCurveTo(240, 340 + i * 90, 480, 500 + i * 90, 720, 410 + i * 90);
          ctx.lineTo(720, 960);
          ctx.lineTo(0, 960);
          ctx.closePath();
          ctx.fillStyle = `rgba(255,255,255,${0.08 + i * 0.04})`;
          ctx.fill();
        }
      } else {
        for (let i = 0; i < 8; i++) {
          ctx.beginPath();
          ctx.arc(120 + (i * 87) % 480, 180 + (i * 119) % 520, 60 + (i % 3) * 35, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,255,0.22)';
          ctx.fill();
        }
      }

      // Label badge in center-top
      ctx.fillStyle = 'rgba(11,13,18,0.45)';
      ctx.beginPath();
      ctx.roundRect(40, 42, 148, 42, 21);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 22px -apple-system, sans-serif';
      ctx.fillText(`ДЕМО ${idx + 1}/${samples.length}`, 60, 70);

      // Title
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = 'bold 42px -apple-system, sans-serif';
      ctx.fillText(s.title, 44, 780);

      return {
        id: `demo-${idx}-${now}`,
        name: s.name,
        size: s.size,
        lastModified: now - s.daysAgo * 86400000,
        url: canvas.toDataURL('image/jpeg', 0.86),
        isObjectUrl: false,
        status: 'pending',
      };
    });
  }

  // ==================== RENDERING ====================
  function renderHome() {
    const active = getActivePhotos();
    const pending = getPendingPhotos();
    const kept = getKeptPhotos();
    const trashed = getTrashedPhotos();

    els.statTotal.textContent = active.length;
    els.statKept.textContent = kept.length;
    els.statTrashed.textContent = trashed.length;

    // Trash badges
    const tCount = trashed.length;
    els.homeTrashBadge.textContent = tCount;
    els.homeTrashBadge.classList.toggle('hidden', tCount === 0);
    els.swipeTrashBadge.textContent = tCount;
    els.swipeTrashBadge.classList.toggle('hidden', tCount === 0);

    // Trash card on home
    els.trashShortcutCard.classList.toggle('has-items', tCount > 0);
    if (tCount > 0) {
      const totalSize = trashed.reduce((acc, p) => acc + (p.size || 0), 0);
      els.trashCardSub.textContent = `${tCount} фото • ${formatBytes(totalSize)} — өшіру үшін басыңыз`;
    } else {
      els.trashCardSub.textContent = 'Оңға сырғытқан фотолар осында түседі';
    }

    // Continue vs start button
    if (pending.length > 0) {
      els.continueBtn.classList.remove('hidden');
      els.continueCount.textContent = pending.length;
      els.startPermissionBtn.className = 'btn btn-secondary';
      els.startPermissionLabel.textContent = 'Тағы фотолар қосу';
      els.heroTitle.textContent = `${pending.length} фото қалды`;
      els.heroDesc.textContent = 'Сұрыптауды жалғастырыңыз немесе корзинаға кіріп таңдалған фотоларды өшіріңіз.';
    } else if (active.length > 0) {
      els.continueBtn.classList.add('hidden');
      els.startPermissionBtn.className = 'btn btn-primary';
      els.startPermissionLabel.textContent = 'Жаңа фотолар таңдау';
      els.heroTitle.textContent = 'Барлық фото сұрыпталды!';
      els.heroDesc.textContent = tCount > 0
        ? `Корзинада ${tCount} фото бар. Қарап шығып, өшіре аласыз.`
        : 'Корзина бос. Тағы да фото қосып сұрыптай аласыз.';
    } else {
      els.continueBtn.classList.add('hidden');
      els.startPermissionBtn.className = 'btn btn-primary';
      els.startPermissionLabel.textContent = 'Галереядан фотоларды таңдау';
      els.heroTitle.textContent = 'Галереяны жылдам тазалаңыз';
      els.heroDesc.textContent = 'Фотолар рет-ретімен ашылады. Оңға сырғытсаңыз — корзинаға түседі, солға сырғытсаңыз — қалады.';
    }

    // Sort button
    els.sortToggleBtn.textContent = state.sortNewest ? 'Жаңасы бірінші' : 'Ескісі бірінші';
    els.sortOrderDesc.textContent = state.sortNewest ? 'Алдымен жаңа фотолар' : 'Алдымен ескі фотолар';
  }

  function createCardElement(photo, isFront) {
    const card = document.createElement('div');
    card.className = `photo-card ${isFront ? 'is-front' : 'is-back'}`;
    card.dataset.id = photo.id;

    const img = document.createElement('img');
    img.src = photo.url;
    img.alt = photo.name;
    img.draggable = false;

    const tintTrash = document.createElement('div');
    tintTrash.className = 'swipe-tint trash';

    const tintKeep = document.createElement('div');
    tintKeep.className = 'swipe-tint keep';

    const stampTrash = document.createElement('div');
    stampTrash.className = 'swipe-stamp trash';
    stampTrash.textContent = 'КОРЗИНА';

    const stampKeep = document.createElement('div');
    stampKeep.className = 'swipe-stamp keep';
    stampKeep.textContent = 'ҚАЛДЫ';

    const gradient = document.createElement('div');
    gradient.className = 'card-gradient';

    const meta = document.createElement('div');
    meta.className = 'card-meta';
    const nameEl = document.createElement('div');
    nameEl.className = 'card-name';
    nameEl.textContent = photo.name;
    const subEl = document.createElement('div');
    subEl.className = 'card-sub';
    const parts = [formatDate(photo.lastModified), formatBytes(photo.size)].filter(Boolean);
    subEl.textContent = parts.join(' • ');
    meta.append(nameEl, subEl);

    card.append(img, tintTrash, tintKeep, stampTrash, stampKeep, gradient, meta);

    if (isFront) {
      attachDragHandlers(card, photo);
    }

    return card;
  }

  function renderDeck() {
    const active = getActivePhotos();
    const pending = getPendingPhotos();
    const kept = getKeptPhotos();
    const trashed = getTrashedPhotos();
    const reviewed = active.length - pending.length;

    els.progressText.textContent = active.length > 0
      ? `${Math.min(reviewed + 1, active.length)} / ${active.length}`
      : '0 / 0';
    els.progressFill.style.width = active.length > 0
      ? `${(reviewed / active.length) * 100}%`
      : '0%';

    els.actionUndoBtn.disabled = state.history.length === 0;
    els.actionKeepBtn.disabled = pending.length === 0;
    els.actionTrashBtn.disabled = pending.length === 0;

    els.swipeTrashBadge.textContent = trashed.length;
    els.swipeTrashBadge.classList.toggle('hidden', trashed.length === 0);

    els.deckArea.innerHTML = '';

    if (pending.length === 0) {
      els.deckArea.classList.add('hidden');
      els.deckDone.classList.remove('hidden');
      els.doneSummary.textContent = `${kept.length} фото қалды • ${trashed.length} фото корзинада`;
      els.doneOpenTrashBtn.classList.toggle('hidden', trashed.length === 0);
      els.progressText.textContent = `${active.length} / ${active.length}`;
      els.progressFill.style.width = '100%';
      return;
    }

    els.deckArea.classList.remove('hidden');
    els.deckDone.classList.add('hidden');

    // Render back card first, front card on top
    if (pending.length > 1) {
      els.deckArea.appendChild(createCardElement(pending[1], false));
    }
    els.deckArea.appendChild(createCardElement(pending[0], true));
  }

  function renderTrash() {
    const trashed = getTrashedPhotos();
    const count = trashed.length;
    const totalSize = trashed.reduce((acc, p) => acc + (p.size || 0), 0);

    els.trashHeaderMeta.textContent = count > 0
      ? `${count} фото • ${formatBytes(totalSize)}`
      : '0 фото';

    els.restoreAllBtn.classList.toggle('hidden', count === 0);
    els.trashHeaderSpacer.classList.toggle('hidden', count > 0);
    els.trashEmpty.classList.toggle('hidden', count > 0);
    els.trashFooter.classList.toggle('hidden', count === 0);
    els.deleteAllCount.textContent = count;

    els.trashGrid.innerHTML = '';

    for (const photo of trashed) {
      const tile = document.createElement('div');
      tile.className = 'trash-item';

      const img = document.createElement('img');
      img.src = photo.url;
      img.alt = photo.name;
      img.loading = 'lazy';

      const sizeBadge = document.createElement('span');
      sizeBadge.className = 'trash-item-size';
      sizeBadge.textContent = formatBytes(photo.size);

      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'trash-item-restore';
      restoreBtn.setAttribute('aria-label', 'Қалпына келтіру');
      restoreBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11"/></svg>';
      restoreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        restorePhoto(photo.id);
      });

      tile.addEventListener('click', () => openPreview(photo.id));
      tile.append(img, sizeBadge, restoreBtn);
      els.trashGrid.appendChild(tile);
    }
  }

  function renderAll() {
    renderHome();
    renderDeck();
    renderTrash();
  }

  // ==================== SWIPE & ACTIONS ====================
  /**
   * Swipe direction per user request:
   * - RIGHT ('trash') -> Корзинаға салады
   * - LEFT  ('keep')  -> Қалдырады
   */
  function applyDecision(photo, direction) {
    const newStatus = direction === 'right' ? 'trashed' : 'kept';
    state.history.push({ photoId: photo.id, prevStatus: photo.status });
    photo.status = newStatus;

    if (navigator.vibrate) {
      navigator.vibrate(direction === 'right' ? 18 : 10);
    }

    renderAll();
  }

  function animateAndDecide(direction) {
    const pending = getPendingPhotos();
    if (pending.length === 0) return;

    const frontCard = els.deckArea.querySelector('.photo-card.is-front');
    if (!frontCard || frontCard.dataset.leaving === '1') return;

    frontCard.dataset.leaving = '1';
    const isRight = direction === 'right';
    const tint = frontCard.querySelector(isRight ? '.swipe-tint.trash' : '.swipe-tint.keep');
    const stamp = frontCard.querySelector(isRight ? '.swipe-stamp.trash' : '.swipe-stamp.keep');
    const backCard = els.deckArea.querySelector('.photo-card.is-back');

    if (tint) tint.style.opacity = '0.9';
    if (stamp) stamp.style.opacity = '1';
    if (backCard) {
      backCard.style.transform = 'scale(1) translateY(0)';
      backCard.style.opacity = '1';
    }

    frontCard.classList.add('animating');
    frontCard.style.transform = `translate3d(${isRight ? 480 : -480}px, 36px, 0) rotate(${isRight ? 22 : -22}deg)`;
    frontCard.style.opacity = '0';

    setTimeout(() => {
      applyDecision(pending[0], direction);
    }, 240);
  }

  function undoLastDecision() {
    if (state.history.length === 0) return;
    const last = state.history.pop();
    const photo = state.photos.find((p) => p.id === last.photoId);
    if (photo && photo.status !== 'deleted') {
      photo.status = 'pending';
      renderAll();
      showToast('Алдыңғы фото қайтарылды');
    }
  }

  function restorePhoto(photoId) {
    const photo = state.photos.find((p) => p.id === photoId);
    if (!photo) return;
    photo.status = 'kept';
    renderAll();
    showToast('Фото қалпына келтірілді');
  }

  function restoreAllTrashed() {
    for (const p of getTrashedPhotos()) {
      p.status = 'kept';
    }
    renderAll();
    showToast('Барлық фото қалпына келтірілді');
  }

  async function deletePhotos(items) {
    if (!items.length) return;
    const result = await MediaBridge.deletePhotosFromDevice(items);

    for (const p of items) {
      p.status = 'deleted';
      if (p.isObjectUrl && p.url) {
        URL.revokeObjectURL(p.url);
        p.url = '';
      }
    }

    state.history = state.history.filter((h) => {
      const target = state.photos.find((p) => p.id === h.photoId);
      return target && target.status !== 'deleted';
    });

    renderAll();

    if (result.deletedFromDevice) {
      showToast(`${items.length} фото телефоннан өшірілді`);
    } else {
      showToast(`${items.length} фото корзинадан өшірілді`);
    }
  }

  function downloadTrashList() {
    const trashed = getTrashedPhotos();
    if (!trashed.length) return;
    const lines = [
      'Фото Тазалағыш — өшіруге таңдалған фотолар тізімі',
      `Күні: ${new Date().toLocaleString()}`,
      `Барлығы: ${trashed.length} фото`,
      '',
      ...trashed.map((p, i) => `${i + 1}. ${p.name} (${formatBytes(p.size)})`),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'oshiriletin-fotolar.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Тізім жүктелді');
  }

  function attachDragHandlers(card, photo) {
    let startX = 0;
    let startY = 0;
    let dx = 0;
    let dy = 0;
    let startTime = 0;
    let dragging = false;

    const tintTrash = card.querySelector('.swipe-tint.trash');
    const tintKeep = card.querySelector('.swipe-tint.keep');
    const stampTrash = card.querySelector('.swipe-stamp.trash');
    const stampKeep = card.querySelector('.swipe-stamp.keep');

    const onDown = (e) => {
      if (card.dataset.leaving === '1') return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      dragging = true;
      state.isDragging = true;
      startX = e.clientX;
      startY = e.clientY;
      dx = 0;
      dy = 0;
      startTime = Date.now();
      card.classList.remove('animating');
      card.setPointerCapture(e.pointerId);
    };

    const onMove = (e) => {
      if (!dragging) return;
      dx = e.clientX - startX;
      dy = e.clientY - startY;
      const rotate = dx * 0.055;
      const progress = Math.min(Math.abs(dx) / 110, 1);

      card.style.transform = `translate3d(${dx}px, ${dy * 0.35}px, 0) rotate(${rotate}deg)`;

      if (dx > 0) {
        // Right = TRASH
        tintTrash.style.opacity = String(progress * 0.85);
        stampTrash.style.opacity = String(progress);
        tintKeep.style.opacity = '0';
        stampKeep.style.opacity = '0';
      } else {
        // Left = KEEP
        tintKeep.style.opacity = String(progress * 0.85);
        stampKeep.style.opacity = String(progress);
        tintTrash.style.opacity = '0';
        stampTrash.style.opacity = '0';
      }

      const backCard = els.deckArea.querySelector('.photo-card.is-back');
      if (backCard) {
        const scale = 0.94 + progress * 0.06;
        const ty = 14 - progress * 14;
        backCard.style.transform = `scale(${scale}) translateY(${ty}px)`;
        backCard.style.opacity = String(0.65 + progress * 0.35);
      }
    };

    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      state.isDragging = false;

      const dt = Math.max(Date.now() - startTime, 1);
      const velocity = Math.abs(dx) / dt;
      const shouldCommit = Math.abs(dx) > 95 || (velocity > 0.5 && Math.abs(dx) > 45);

      if (shouldCommit) {
        const isRight = dx > 0;
        card.dataset.leaving = '1';
        card.classList.add('animating');
        card.style.transform = `translate3d(${isRight ? 480 : -480}px, ${dy * 0.5 + 30}px, 0) rotate(${isRight ? 24 : -24}deg)`;
        card.style.opacity = '0';
        setTimeout(() => {
          applyDecision(photo, isRight ? 'right' : 'left');
        }, 220);
      } else {
        card.classList.add('animating');
        card.style.transform = 'translate3d(0, 0, 0) rotate(0deg)';
        tintTrash.style.opacity = '0';
        tintKeep.style.opacity = '0';
        stampTrash.style.opacity = '0';
        stampKeep.style.opacity = '0';

        const backCard = els.deckArea.querySelector('.photo-card.is-back');
        if (backCard) {
          backCard.style.transform = 'scale(0.94) translateY(14px)';
          backCard.style.opacity = '0.65';
        }
      }
    };

    card.addEventListener('pointerdown', onDown);
    card.addEventListener('pointermove', onMove);
    card.addEventListener('pointerup', onUp);
    card.addEventListener('pointercancel', onUp);
  }

  // ==================== PREVIEW ====================
  function openPreview(photoId) {
    const photo = state.photos.find((p) => p.id === photoId);
    if (!photo) return;
    state.previewId = photoId;
    els.previewImg.src = photo.url;
    els.previewName.textContent = photo.name;
    els.previewInfo.textContent = [formatDate(photo.lastModified), formatBytes(photo.size)].filter(Boolean).join(' • ');
    openModal('previewModal');
  }

  // ==================== EVENT LISTENERS ====================
  // Detect iOS where webkitdirectory isn't supported for the Photos library
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOS && els.folderBtn) {
    els.folderBtn.classList.add('hidden');
  }

  function handleSelectedFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    if (!files.length) {
      showToast('Фото таңдалмады');
      return;
    }

    // If previous list was only demo photos, replace cleanly
    const onlyDemo = state.photos.length > 0 && state.photos.every((p) => p.id.startsWith('demo-'));
    if (onlyDemo) {
      state.photos = [];
      state.history = [];
    }

    const existingKeys = new Set(state.photos.map((p) => `${p.name}_${p.size}_${p.lastModified}`));
    let added = 0;

    for (const file of files) {
      const key = `${file.name}_${file.size}_${file.lastModified}`;
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);

      state.photos.push({
        id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: file.name,
        size: file.size,
        lastModified: file.lastModified || Date.now(),
        url: URL.createObjectURL(file),
        isObjectUrl: true,
        status: 'pending',
      });
      added++;
    }

    sortPhotos();
    renderAll();

    if (added > 0) {
      showToast(`${added} фото жүктелді`);
      switchScreen(els.swipeScreen);
    } else {
      showToast('Бұл фотолар бұрыннан қосылған');
    }
  }

  // Open OS photo picker directly on 1 tap (Safari blocks custom full-library permission popups)
  els.startPermissionBtn.addEventListener('click', () => {
    els.photoInput.value = '';
    els.photoInput.click();
  });

  els.confirmPermissionBtn.addEventListener('click', () => {
    closeModal('permissionModal');
    els.photoInput.value = '';
    els.photoInput.click();
  });

  els.folderBtn.addEventListener('click', () => {
    els.folderInput.value = '';
    els.folderInput.click();
  });

  els.photoInput.addEventListener('change', (e) => handleSelectedFiles(e.target.files));
  els.folderInput.addEventListener('change', (e) => handleSelectedFiles(e.target.files));

  els.demoBtn.addEventListener('click', () => {
    revokeOldObjectUrls();
    state.photos = createDemoPhotos();
    state.history = [];
    sortPhotos();
    renderAll();
    switchScreen(els.swipeScreen);
    showToast('Демо фотолар ашылды');
  });

  els.continueBtn.addEventListener('click', () => {
    renderDeck();
    switchScreen(els.swipeScreen);
  });

  // Home -> Trash
  els.homeTrashBtn.addEventListener('click', () => {
    renderTrash();
    switchScreen(els.trashScreen);
  });
  els.trashShortcutCard.addEventListener('click', () => {
    renderTrash();
    switchScreen(els.trashScreen);
  });

  // Swipe screen header buttons
  els.closeSwipeBtn.addEventListener('click', () => {
    renderHome();
    switchScreen(els.homeScreen);
  });
  els.swipeTrashQuickBtn.addEventListener('click', () => {
    renderTrash();
    switchScreen(els.trashScreen);
  });

  // Done state buttons
  els.doneOpenTrashBtn.addEventListener('click', () => {
    renderTrash();
    switchScreen(els.trashScreen);
  });
  els.doneHomeBtn.addEventListener('click', () => {
    renderHome();
    switchScreen(els.homeScreen);
  });

  // Bottom swipe controls
  els.actionKeepBtn.addEventListener('click', () => animateAndDecide('left'));
  els.actionTrashBtn.addEventListener('click', () => animateAndDecide('right'));
  els.actionUndoBtn.addEventListener('click', undoLastDecision);

  // Sort toggle
  els.sortToggleBtn.addEventListener('click', () => {
    state.sortNewest = !state.sortNewest;
    sortPhotos();
    renderAll();
  });

  // Info modal
  els.infoBannerBtn.addEventListener('click', () => openModal('infoModal'));

  // Trash screen buttons
  els.trashBackBtn.addEventListener('click', () => {
    renderHome();
    switchScreen(els.homeScreen);
  });
  els.restoreAllBtn.addEventListener('click', restoreAllTrashed);

  els.deleteAllBtn.addEventListener('click', () => {
    const trashed = getTrashedPhotos();
    if (!trashed.length) return;
    const totalSize = trashed.reduce((acc, p) => acc + (p.size || 0), 0);
    els.deleteModalDesc.textContent = `Корзинадағы ${trashed.length} фото (${formatBytes(totalSize)}) өшіріледі.`;
    openModal('deleteModal');
  });

  els.confirmDeleteBtn.addEventListener('click', async () => {
    closeModal('deleteModal');
    await deletePhotos(getTrashedPhotos());
  });

  els.downloadListBtn.addEventListener('click', downloadTrashList);

  // Preview actions
  els.previewRestoreBtn.addEventListener('click', () => {
    if (state.previewId) restorePhoto(state.previewId);
    closeModal('previewModal');
  });

  els.previewDeleteBtn.addEventListener('click', async () => {
    if (state.previewId) {
      const target = state.photos.find((p) => p.id === state.previewId);
      if (target) await deletePhotos([target]);
    }
    closeModal('previewModal');
  });

  // Generic modal close
  document.querySelectorAll('[data-close]').forEach((el) => {
    el.addEventListener('click', () => closeModal(el.dataset.close));
  });

  // Keyboard shortcuts for desktop testing
  window.addEventListener('keydown', (e) => {
    if (!els.swipeScreen.classList.contains('active')) return;
    const openAnyModal = document.querySelector('.modal:not(.hidden)');
    if (openAnyModal) return;

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      animateAndDecide('right');
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      animateAndDecide('left');
    } else if (e.key === 'Escape') {
      renderHome();
      switchScreen(els.homeScreen);
    } else if ((e.key === 'z' || e.key === 'Z') && (e.ctrlKey || e.metaKey || !e.shiftKey)) {
      undoLastDecision();
    }
  });

  // Initial render
  renderAll();
})();

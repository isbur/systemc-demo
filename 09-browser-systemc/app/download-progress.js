/**
 * Прогресс загрузки для страницы без фреймворка.
 * Полоска — Shoelace <sl-progress-bar> (vendor/shoelace, MIT):
 * determinate, когда браузер сообщил честный Content-Length,
 * и встроенная indeterminate-анимация, когда размер неизвестен.
 * Скачивание сюда не входит: сюда приходят уже посчитанные байты.
 */

const UNITS = ['Б', 'КБ', 'МБ', 'ГБ'];

export function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  let value = n;
  let index = 0;
  while (value >= 1024 && index < UNITS.length - 1) {
    value /= 1024;
    index += 1;
  }
  const digits = index === 0 || value >= 100 ? 0 : 1;
  const text = index === 0
    ? String(Math.round(value))
    : value.toLocaleString('ru-RU', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  return `${text} ${UNITS[index]}`;
}

/**
 * Content-Length у сжатого ответа — это размер на проводе.
 * fetch().body отдаёт уже распакованные байты, поэтому такой
 * заголовок нельзя рисовать как знаменатель. null → размер неизвестен.
 */
export function downloadTotal(headers) {
  if (!headers || typeof headers.get !== 'function') return null;
  const encoding = String(headers.get('content-encoding') || '').trim().toLowerCase();
  if (encoding && encoding !== 'identity') return null;
  const size = Number.parseInt(headers.get('content-length') || '', 10);
  if (!Number.isFinite(size) || size <= 0) return null;
  return size;
}

/**
 * @param {number} value загруженные байты или числитель доли
 * @param {number} max полный размер или знаменатель доли
 * @param {string} label
 * @param {{ bytes?: boolean, indeterminate?: boolean }} [extra]
 */
export function progressView(value, max, label, extra = {}) {
  const title = label || 'Загрузка';
  const bytes = extra.bytes === true;
  const loaded = Number.isFinite(Number(value)) ? Number(value) : 0;
  const total = Number.isFinite(Number(max)) ? Number(max) : 0;
  const unknown = extra.indeterminate === true || total <= 0;
  if (unknown) {
    const detail = bytes && loaded > 0 ? `загружено ${formatBytes(loaded)}` : 'загрузка…';
    return { mode: 'indeterminate', percent: null, title, detail, done: false };
  }
  const percent = Math.max(0, Math.min(100, (loaded / total) * 100));
  const detail = bytes
    ? `${formatBytes(loaded)} / ${formatBytes(total)} · ${Math.round(percent)}%`
    : `${Math.round(percent)}%`;
  return {
    mode: 'determinate',
    percent,
    title,
    detail,
    done: !bytes && percent >= 100,
  };
}

export function mountDownloadProgress(host) {
  const row = document.createElement('div');
  row.className = 'download-progress__row';
  const titleEl = document.createElement('span');
  titleEl.className = 'download-progress__title';
  const detailEl = document.createElement('span');
  detailEl.className = 'download-progress__bytes';
  row.append(titleEl, detailEl);
  host.replaceChildren(row);
  host.hidden = true;

  let bar = null;
  let ready = null;
  let hideTimer = 0;
  let throttleTimer = 0;
  let pending = null;
  let generation = 0;
  let lastPaint = 0;

  function ensureBar() {
    ready ??= import('./vendor/shoelace/progress-bar.js').then(() => {
      bar = document.createElement('sl-progress-bar');
      bar.className = 'download-progress__bar';
      bar.style.setProperty('--height', '8px');
      bar.style.setProperty('--track-color', '#2a2a44');
      bar.style.setProperty('--indicator-color', '#4fc3f7');
      bar.style.setProperty('--sl-border-radius-pill', '999px');
      bar.style.setProperty('--sl-shadow-small', '0 0 0 transparent');
      host.append(bar);
    }).catch((error) => {
      ready = null;
      console.error(error);
    });
    return ready;
  }

  function paint(view, gen) {
    titleEl.textContent = view.title;
    detailEl.textContent = view.detail;
    host.classList.toggle('is-indeterminate', view.mode === 'indeterminate');
    host.hidden = false;
    return ensureBar()?.then(() => {
      if (gen !== generation || !bar) return;
      const indeterminate = view.mode === 'indeterminate';
      bar.indeterminate = indeterminate;
      bar.value = indeterminate ? 0 : view.percent;
      bar.label = `${view.title}. ${view.detail}`;
    });
  }

  function flush() {
    throttleTimer = 0;
    if (!pending) return Promise.resolve();
    const view = pending;
    pending = null;
    lastPaint = Date.now();
    const gen = generation;
    const painted = paint(view, gen);
    window.clearTimeout(hideTimer);
    if (view.done) {
      hideTimer = window.setTimeout(() => {
        if (gen === generation) host.hidden = true;
      }, 1600);
    }
    return painted;
  }

  function setProgress(value, max, label, extra) {
    window.clearTimeout(hideTimer);
    if (extra?.hide) {
      generation += 1;
      window.clearTimeout(throttleTimer);
      throttleTimer = 0;
      pending = null;
      host.hidden = true;
      return Promise.resolve();
    }
    const view = progressView(value, max, label, extra);
    generation += 1;
    pending = view;
    const due = view.done || Date.now() - lastPaint >= 80;
    if (due) {
      window.clearTimeout(throttleTimer);
      return flush();
    }
    if (!throttleTimer) throttleTimer = window.setTimeout(flush, 80);
    return Promise.resolve();
  }

  return {
    setProgress,
    hide() {
      return setProgress(0, 0, '', { hide: true });
    },
  };
}

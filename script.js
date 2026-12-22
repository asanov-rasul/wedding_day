const envelopeScreen = document.querySelector('#envelope-screen');
const envelopeArt = document.querySelector('.envelope-art');
const openingScreen = document.querySelector('#opening-screen');
const invitation = document.querySelector('#invitation');
const openButton = document.querySelector('#open-invitation');
const openingVideo = document.querySelector('#opening-video');
const skipOpening = document.querySelector('#skip-opening');
const music = document.querySelector('#background-music');
const musicToggle = document.querySelector('#music-toggle');
const heroVideo = document.querySelector('#hero-video');
const mapButton = document.querySelector('#map-load');
const timeline = document.querySelector('.timeline');

const weddingDate = new Date('2027-04-17T18:00:00+05:00');

// Loading rules for slow connections:
// 1. The guest never waits for a video. Pictures come first; a video or the music
//    is switched on only after it has been downloaded completely, so it cannot stutter.
// 2. Files are downloaded in order of importance, not all at once.
// 3. Every heavy file has two versions: data-full (best quality) and a lighter one
//    for connections slower than FAST_BYTES_PER_SECOND.
const FAST_BYTES_PER_SECOND = 90 * 1024;
const VERY_SLOW_BYTES_PER_SECOND = 22 * 1024; // the envelope video would not arrive in time anyway
const OPENING_WAIT_MS = 1500; // wait for the envelope video only if it needs less than this
const STALL_MS = 12000; // no data for this long means the connection has dropped
const ATTEMPTS = 4;
// A moment of silence. Phones allow sound only after a tap, so it is played on the tap
// and the real music takes its place as soon as it is ready.
const SILENCE = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';
const saveData = Boolean(navigator.connection?.saveData);

let countdownTimer;
let timelineUpdateFrame = 0;
let opened = false;
let musicUrl = '';
let musicShouldPlay = false;

let bytesPerSecond = 0;

// The first estimate comes from the files that the browser has already received.
function measureFirstFiles() {
  const files = performance.getEntriesByType('resource').filter((entry) => entry.encodedBodySize > 0);
  if (!files.length) return;
  const bytes = files.reduce((sum, entry) => sum + entry.encodedBodySize, 0);
  const start = Math.min(...files.map((entry) => entry.startTime));
  const end = Math.max(...files.map((entry) => entry.responseEnd));
  bytesPerSecond = bytes / Math.max(0.001, (end - start) / 1000);
}

function isFast() {
  return !saveData && bytesPerSecond >= FAST_BYTES_PER_SECOND;
}

function bestVersion(element) {
  return isFast() && element.dataset.full ? element.dataset.full : element.dataset.src;
}

const sleep = (ms) => new Promise((resolve) => { window.setTimeout(resolve, ms); });

// Downloads a whole file, starting again if the connection drops.
function download(url) {
  const job = { loaded: 0, total: 0, startedAt: performance.now(), cancelled: false, url: '' };
  let controller;

  async function attempt() {
    controller = new AbortController();
    let stallTimer;
    const watch = () => {
      window.clearTimeout(stallTimer);
      stallTimer = window.setTimeout(() => controller.abort(), STALL_MS);
    };

    job.loaded = 0;
    job.startedAt = performance.now();
    watch();
    try {
      const response = await fetch(url, { signal: controller.signal, priority: 'low' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      job.total = Number(response.headers.get('content-length')) || 0;

      const reader = response.body.getReader();
      const chunks = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        job.loaded += value.length;
        watch();
      }
      bytesPerSecond = job.loaded / Math.max(0.001, (performance.now() - job.startedAt) / 1000);
      return URL.createObjectURL(new Blob(chunks, { type: response.headers.get('content-type') || '' }));
    } finally {
      window.clearTimeout(stallTimer);
    }
  }

  job.done = (async () => {
    for (let i = 1; i <= ATTEMPTS && !job.cancelled; i += 1) {
      try {
        job.url = await attempt();
        return job.url;
      } catch {
        if (!job.cancelled && i < ATTEMPTS) await sleep(1000 * i);
      }
    }
    return '';
  })();

  job.cancel = () => {
    job.cancelled = true;
    controller?.abort();
  };
  job.remainingMs = () => {
    if (job.url) return 0;
    if (!job.loaded || !job.total) return Infinity;
    return (job.total - job.loaded) * ((performance.now() - job.startedAt) / job.loaded);
  };
  return job;
}

// Shows a picture only when it is complete, so it never appears in strips.
async function showPicture(image, url = bestVersion(image)) {

  for (let i = 1; i <= ATTEMPTS; i += 1) {
    const loader = new Image();
    const loaded = new Promise((resolve) => {
      loader.onload = () => resolve(true);
      loader.onerror = () => resolve(false);
    });
    loader.src = i === 1 ? url : `${url}?retry=${i}`;

    if (await Promise.race([loaded, sleep(STALL_MS)])) {
      image.src = loader.src;
      image.removeAttribute('data-src');
      return;
    }
    await sleep(1000 * i);
  }
}

function loadHeadingFonts() {
  if (!document.fonts?.load) return Promise.resolve();
  return Promise.allSettled([
    document.fonts.load('400 83px "Great Vibes"', 'Расул'),
    document.fonts.load('400 27px "Wedding Serif"', '17.04.27'),
  ]);
}

// A browser does not ask again for a font that has failed to arrive.
// Adding the same style sheet once more makes it do so.
let fontRetries = 0;
let fontRetryPending = false;

document.fonts?.addEventListener?.('loadingerror', async () => {
  if (fontRetryPending || fontRetries >= ATTEMPTS) return;
  fontRetryPending = true;
  fontRetries += 1;
  await sleep(1000 * fontRetries);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `styles.css?v=3&fonts=${fontRetries}`;
  document.head.append(link);
  fontRetryPending = false;
});

let openingJob;

async function loadEverything() {
  if (!envelopeArt.complete) {
    await Promise.race([
      new Promise((resolve) => { envelopeArt.addEventListener('load', resolve, { once: true }); }),
      sleep(8000),
    ]);
  }

  measureFirstFiles();
  if (isFast()) showPicture(envelopeArt, envelopeArt.dataset.full);

  // The envelope video goes first: the next pictures arrive while it is playing.
  const videoFirst = bytesPerSecond >= VERY_SLOW_BYTES_PER_SECOND;
  if (videoFirst) await loadOpeningVideo();

  // What the guest sees next.
  const heroPicture = showPicture(document.querySelector('.hero-picture'));
  await Promise.race([Promise.all([heroPicture, loadHeadingFonts()]), sleep(15000)]);

  if (!videoFirst) await loadOpeningVideo();

  // The rest of the page from top to bottom.
  new Image().src = 'assets/reference/ref_tild3134_623915249_2629494717.webp';
  for (const image of document.querySelectorAll('img[data-src]')) await showPicture(image);

  // Sound and moving background come last.
  if (!musicUrl) await loadMusic();
  if (!saveData) await loadHeroVideo();
}

async function loadOpeningVideo() {
  if (opened || saveData) return;
  openingJob = download(bestVersion(openingVideo));
  const url = await openingJob.done;
  if (url && !openingVideo.src) openingVideo.src = url;
}

async function loadHeroVideo() {
  const url = await download(bestVersion(heroVideo)).done;
  if (!url) return;

  heroVideo.addEventListener('playing', () => heroVideo.classList.add('is-ready'), { once: true });
  heroVideo.src = url;
  playHero();
}

function playHero() {
  if (!invitation.hidden && heroVideo.src && heroVideo.paused) heroVideo.play().catch(() => {});
}

function updateTimelineFlower() {
  if (timelineUpdateFrame || !timeline) return;

  timelineUpdateFrame = window.requestAnimationFrame(() => {
    timelineUpdateFrame = 0;
    const flower = timeline.querySelector('.timeline-flower');
    const items = timeline.querySelectorAll('li');
    if (!flower || items.length < 2) return;

    const timelineRect = timeline.getBoundingClientRect();
    const firstRect = items[0].getBoundingClientRect();
    const lastRect = items[items.length - 1].getBoundingClientRect();
    const firstCenter = firstRect.top - timelineRect.top + firstRect.height / 2;
    const lastCenter = lastRect.top - timelineRect.top + lastRect.height / 2;
    const centerInTimeline = window.innerHeight * 0.46 - timelineRect.top;
    const flowerCenter = Math.min(lastCenter, Math.max(firstCenter, centerInTimeline));
    const y = flowerCenter - flower.offsetHeight / 2;

    flower.style.setProperty('--flower-y', `${y}px`);
  });
}

function startCountdown() {
  const units = {
    days: document.querySelector('#days'),
    hours: document.querySelector('#hours'),
    minutes: document.querySelector('#minutes'),
    seconds: document.querySelector('#seconds'),
  };

  function updateValue(element, value) {
    const previous = element.dataset.value ?? element.textContent.trim();
    if (previous === value) return;

    element.dataset.value = value;
    if (previous === '—') {
      element.textContent = value;
      return;
    }

    const outgoing = document.createElement('span');
    outgoing.className = 'countdown-value countdown-value--out';
    outgoing.textContent = previous;

    const incoming = document.createElement('span');
    incoming.className = 'countdown-value countdown-value--in';
    incoming.textContent = value;
    incoming.addEventListener('animationend', () => {
      if (element.dataset.value === value) element.textContent = value;
    }, { once: true });

    element.replaceChildren(outgoing, incoming);
  }

  const labels = {
    days: ['день', 'дня', 'дней'],
    hours: ['час', 'часа', 'часов'],
    minutes: ['минута', 'минуты', 'минут'],
    seconds: ['секунда', 'секунды', 'секунд'],
  };
  const plural = new Intl.PluralRules('ru');

  function updateLabel(unit, number) {
    const [one, few, many] = labels[unit];
    const label = { one, few }[plural.select(number)] ?? many;
    const element = units[unit].nextElementSibling;
    if (element.textContent !== label) element.textContent = label;
  }

  function showWeddingStarted() {
    window.clearInterval(countdownTimer);
    document.querySelector('#countdown').hidden = true;
    document.querySelector('#countdown-title').textContent = 'Этот день настал!';
    document.querySelector('.countdown-caption').textContent = 'Спасибо, что разделяете с нами нашу радость';
  }

  function update() {
    const secondsLeft = Math.floor((weddingDate.getTime() - Date.now()) / 1000);
    if (secondsLeft <= 0) {
      showWeddingStarted();
      return;
    }

    const days = Math.floor(secondsLeft / 86400);
    const hours = Math.floor((secondsLeft % 86400) / 3600);
    const minutes = Math.floor((secondsLeft % 3600) / 60);
    const seconds = secondsLeft % 60;

    updateValue(units.days, String(days).padStart(2, '0'));
    updateValue(units.hours, String(hours).padStart(2, '0'));
    updateValue(units.minutes, String(minutes).padStart(2, '0'));
    updateValue(units.seconds, String(seconds).padStart(2, '0'));

    updateLabel('days', days);
    updateLabel('hours', hours);
    updateLabel('minutes', minutes);
    updateLabel('seconds', seconds);
  }

  countdownTimer = window.setInterval(update, 1000);
  update();
}

// The button shows what the guest asked for; "is-loading" means the sound is still on its way.
function updateMusicButton() {
  const sounding = Boolean(musicUrl) && music.src === musicUrl && !music.paused;
  musicToggle.classList.toggle('is-playing', musicShouldPlay);
  musicToggle.classList.toggle('is-loading', musicShouldPlay && !sounding);
  musicToggle.setAttribute('aria-pressed', String(musicShouldPlay));
  musicToggle.setAttribute('aria-label', musicShouldPlay ? 'Выключить музыку' : 'Включить музыку');
}

let musicLoading;

function loadMusic() {
  musicLoading ??= download(bestVersion(music)).done.then((url) => {
    musicUrl = url;
    if (!url) {
      musicLoading = undefined;
      musicShouldPlay = false;
      updateMusicButton();
    } else if (musicShouldPlay) {
      playMusic();
    }
  });
  return musicLoading;
}

function playMusic() {
  musicShouldPlay = true;
  const source = musicUrl || SILENCE;
  if (music.src !== source) music.src = source;
  music.loop = source !== SILENCE;
  music.volume = 0.38;

  music.play().catch((error) => {
    // AbortError only means that the sound was paused or replaced before it began.
    if (error.name === 'AbortError' || source === SILENCE) return;
    musicShouldPlay = false;
    updateMusicButton();
  });
  updateMusicButton();
}

function pauseMusic() {
  musicShouldPlay = false;
  music.pause();
  updateMusicButton();
}

function showInvitation() {
  if (!invitation.hidden) return;

  invitation.hidden = false;
  musicToggle.hidden = false;
  startCountdown();
  observeSections();
  updateTimelineFlower();
  playHero();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

// Opens the envelope without the video: it comes closer and melts into the first page.
function openWithoutVideo() {
  openingJob?.cancel();
  showInvitation();
  envelopeScreen.classList.remove('is-waiting');
  envelopeScreen.classList.add('is-leaving');
  window.setTimeout(() => { envelopeScreen.hidden = true; }, 900);
}

function openWithVideo() {
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    window.clearInterval(timer);
    openingVideo.pause();
    showInvitation();
    envelopeScreen.hidden = true;
    openingScreen.classList.add('is-leaving');
    window.setTimeout(() => { openingScreen.hidden = true; }, 700);
  };

  const startedAt = performance.now();
  const timer = window.setInterval(() => {
    const elapsed = performance.now() - startedAt;
    const nearEnd = openingVideo.duration - openingVideo.currentTime <= 0.5;
    const stuck = elapsed > 1200 && openingVideo.currentTime === 0;
    if (nearEnd || stuck || elapsed > 6000) finish();
  }, 50);

  // The still envelope stays underneath until the video really moves.
  openingVideo.addEventListener('ended', finish, { once: true });
  skipOpening.addEventListener('click', finish, { once: true });
  openingScreen.hidden = false;
  openingVideo.play().catch(finish);
}

async function openInvitation() {
  if (opened) return;
  opened = true;
  playMusic();

  // Without the styles the invitation would be a heap of text.
  for (let i = 0; i < 100 && !window.stylesReady; i += 1) await sleep(100);

  if (openingJob && !openingJob.url && openingJob.remainingMs() <= OPENING_WAIT_MS) {
    envelopeScreen.classList.add('is-waiting');
    await Promise.race([openingJob.done, sleep(OPENING_WAIT_MS + 300)]);
  }

  if (openingJob?.url) {
    if (!openingVideo.src) openingVideo.src = openingJob.url;
    openWithVideo();
  } else {
    openWithoutVideo();
  }
}

function showMap() {
  const frame = document.createElement('iframe');
  frame.title = mapButton.dataset.title;
  frame.src = mapButton.dataset.src;
  frame.referrerPolicy = 'no-referrer-when-downgrade';
  frame.allowFullscreen = true;
  const label = mapButton.querySelector('span');
  label.textContent = 'Карта загружается…';
  // The drawing stays until Google has had a moment to paint the map.
  frame.addEventListener('load', async () => {
    await sleep(1500);
    frame.classList.add('is-ready');
    await sleep(600);
    mapButton.remove();
  }, { once: true });
  window.setTimeout(() => {
    if (!frame.classList.contains('is-ready')) label.textContent = 'Интернет медленный, подождите…';
  }, 15000);
  mapButton.before(frame);
}

function observeSections() {
  const sections = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window)) {
    sections.forEach((section) => section.classList.add('is-visible'));
    return;
  }

  const observer = new IntersectionObserver((entries, currentObserver) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        currentObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.13 });

  sections.forEach((section) => observer.observe(section));
}

openButton.addEventListener('click', openInvitation);
mapButton.addEventListener('click', showMap, { once: true });

musicToggle.addEventListener('click', () => {
  if (musicShouldPlay) {
    pauseMusic();
  } else {
    playMusic();
    if (!musicUrl) loadMusic();
  }
});
['playing', 'pause'].forEach((eventName) => music.addEventListener(eventName, updateMusicButton));

window.addEventListener('scroll', updateTimelineFlower, { passive: true });
window.addEventListener('resize', updateTimelineFlower);

loadEverything();
// The guest may have tapped the envelope before this file arrived.
if (window.tappedEarly) openInvitation();

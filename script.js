const envelopeScreen = document.querySelector('#envelope-screen');
const openingScreen = document.querySelector('#opening-screen');
const invitation = document.querySelector('#invitation');
const openButton = document.querySelector('#open-invitation');
const openingVideo = document.querySelector('#opening-video');
const skipOpening = document.querySelector('#skip-opening');
const music = document.querySelector('#background-music');
const musicToggle = document.querySelector('#music-toggle');
const heroVideo = document.querySelector('.hero-video');
const timeline = document.querySelector('.timeline');

const weddingDate = new Date('2027-04-17T18:00:00+05:00');
const criticalFonts = [
  ['400 83px "Great Vibes"', 'Расул Фарида &'],
  ['400 27px "Wedding Serif"', '17.04.27'],
];
// How long the guest may look at a video that does not move before we skip it.
const OPENING_STALL_MS = 3500;
const FONT_WAIT_MS = 1500;

let countdownTimer;
let openingWatchdog;
let timelineUpdateFrame = 0;
let openingRevealFrame = 0;
let heroLoadingStarted = false;
let musicShouldPlay = false;
let criticalFontsPromise;
let revealPending = false;
let openingFailed = false;

function isMediaFullyBuffered(media) {
  if (!media || !Number.isFinite(media.duration) || media.duration <= 0 || !media.buffered.length) return false;
  return media.buffered.start(0) <= 0.1 && media.buffered.end(media.buffered.length - 1) >= media.duration - 0.15;
}

function startHeroVideoLoading() {
  if (heroLoadingStarted || !heroVideo?.dataset.src) return;

  heroLoadingStarted = true;
  heroVideo.preload = 'auto';
  heroVideo.src = heroVideo.dataset.src;
  heroVideo.load();
}

function loadCriticalFonts() {
  if (!document.fonts?.load) return Promise.resolve();
  if (!criticalFontsPromise) {
    const fonts = Promise.allSettled(
      criticalFonts.map(([font, sample]) => document.fonts.load(font, sample)),
    );
    const timeout = new Promise((resolve) => { window.setTimeout(resolve, FONT_WAIT_MS); });
    criticalFontsPromise = Promise.race([fonts, timeout]).then(() => undefined);
  }
  return criticalFontsPromise;
}

function maybeStartHeroVideoLoading() {
  if (isMediaFullyBuffered(openingVideo)) startHeroVideoLoading();
}

function playHeroWhenReady() {
  if (!invitation.hidden && heroLoadingStarted && heroVideo.paused) {
    heroVideo.play().catch(() => {});
  }
}

function revealNearOpeningEnd() {
  openingRevealFrame = 0;
  const remaining = openingVideo.duration - openingVideo.currentTime;

  if (Number.isFinite(remaining) && remaining <= 0.5) {
    revealPage();
    return;
  }

  openingRevealFrame = window.requestAnimationFrame(revealNearOpeningEnd);
}

// Opens the invitation when the envelope video fails to load or gets stuck.
function watchOpening() {
  let lastTime = openingVideo.currentTime;
  let lastProgress = performance.now();

  window.clearInterval(openingWatchdog);
  openingWatchdog = window.setInterval(() => {
    if (openingVideo.currentTime !== lastTime) {
      lastTime = openingVideo.currentTime;
      lastProgress = performance.now();
    } else if (performance.now() - lastProgress >= OPENING_STALL_MS) {
      revealPage();
    }
  }, 250);
}

function handleOpeningError() {
  openingFailed = true;
  startHeroVideoLoading();
  if (!openingScreen.hidden) revealPage();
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
  musicToggle.classList.toggle('is-playing', musicShouldPlay);
  musicToggle.classList.toggle('is-loading', musicShouldPlay && (music.paused || music.readyState < 3));
  musicToggle.setAttribute('aria-pressed', String(musicShouldPlay));
  musicToggle.setAttribute('aria-label', musicShouldPlay ? 'Выключить музыку' : 'Включить музыку');
}

// Must be called straight from a tap: phones only allow sound that a tap has started.
function playMusic() {
  musicShouldPlay = true;
  if (!music.getAttribute('src') || music.error) {
    music.src = music.dataset.src;
    music.load();
  }
  music.volume = 0.38;

  music.play().catch((error) => {
    // AbortError only means that the guest has paused before the sound began.
    if (error.name === 'AbortError') return;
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

function revealPage() {
  if (!invitation.hidden || revealPending) return;
  revealPending = true;
  window.clearInterval(openingWatchdog);
  window.cancelAnimationFrame(openingRevealFrame);
  openingRevealFrame = 0;

  loadCriticalFonts().finally(() => {
    revealPending = false;
    if (!invitation.hidden) return;

    window.clearInterval(countdownTimer);
    openingVideo.pause();
    envelopeScreen.hidden = true;
    openingScreen.hidden = true;
    invitation.hidden = false;
    musicToggle.hidden = false;
    startCountdown();
    observeSections();
    updateTimelineFlower();
    startHeroVideoLoading();
    playHeroWhenReady();
    window.scrollTo({ top: 0, behavior: 'auto' });
  });
}

function openInvitation() {
  envelopeScreen.hidden = true;
  openingScreen.hidden = false;
  playMusic();

  if (openingFailed) {
    revealPage();
    return;
  }

  watchOpening();
  openingVideo.currentTime = 0;
  openingVideo.play().then(() => {
    openingRevealFrame = window.requestAnimationFrame(revealNearOpeningEnd);
  }).catch(() => {
    window.setTimeout(revealPage, 900);
  });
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
skipOpening.addEventListener('click', revealPage);
openingVideo.addEventListener('ended', revealPage);

musicToggle.addEventListener('click', () => {
  if (musicShouldPlay) pauseMusic();
  else playMusic();
});

['playing', 'waiting', 'pause'].forEach((eventName) => {
  music.addEventListener(eventName, updateMusicButton);
});

['progress', 'loadedmetadata', 'loadeddata', 'canplay'].forEach((eventName) => {
  openingVideo.addEventListener(eventName, maybeStartHeroVideoLoading);
  heroVideo.addEventListener(eventName, playHeroWhenReady);
});

window.addEventListener('scroll', updateTimelineFlower, { passive: true });
window.addEventListener('resize', updateTimelineFlower);

// Keep the invitation usable if the envelope video cannot be loaded or decoded.
// A failed download is reported on <source>, a broken file on <video>.
openingVideo.addEventListener('error', handleOpeningError, { once: true });
openingVideo.querySelector('source').addEventListener('error', handleOpeningError, { once: true });

loadCriticalFonts();
maybeStartHeroVideoLoading();
if (openingVideo.networkState === HTMLMediaElement.NETWORK_EMPTY) openingVideo.load();
if (openingVideo.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) handleOpeningError();

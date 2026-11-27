(function () {
  'use strict';

  var yearEl = document.getElementById('asmr-year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  var app = document.getElementById('asmr-app');
  if (!app) return;

  var tracksUrl = app.getAttribute('data-tracks-url') || '/asmr/tracks.json';
  var baseUrlOverride = (app.getAttribute('data-audio-base-url') || '').trim();

  var els = {
    deck: document.getElementById('asmr-deck'),
    stage: document.getElementById('asmr-stage'),
    fieldCanvas: document.getElementById('asmr-field-canvas'),
    ghost: document.getElementById('asmr-ghost'),
    spectrumCanvas: document.getElementById('asmr-spectrum-canvas'),
    rmsReadout: document.getElementById('asmr-rms-readout'),
    pointerState: document.getElementById('asmr-pointer-state'),
    statusText: document.getElementById('asmr-status-text'),
    trackCounter: document.getElementById('asmr-track-counter'),
    nowReg: document.getElementById('asmr-now-register'),
    nowLang: document.getElementById('asmr-now-lang'),
    nowThread: document.getElementById('asmr-now-thread'),
    chainHead: document.getElementById('asmr-chain-head'),
    chainTitle: document.getElementById('asmr-chain-title'),
    chainArc: document.getElementById('asmr-chain-arc'),
    quoteScroll: document.getElementById('asmr-quote-scroll'),
    nowId: document.getElementById('asmr-now-id'),
    nowUrl: document.getElementById('asmr-now-url'),
    metaCount: document.getElementById('asmr-meta-count'),
    metaDuration: document.getElementById('asmr-meta-duration'),
    audio: document.getElementById('asmr-audio'),
    seek: document.getElementById('asmr-seek'),
    seekFill: document.getElementById('asmr-seek-fill'),
    timeCurrent: document.getElementById('asmr-time-current'),
    timeTotal: document.getElementById('asmr-time-total'),
    prevBtn: document.getElementById('asmr-prev'),
    playBtn: document.getElementById('asmr-play'),
    playIcon: document.getElementById('asmr-play-icon'),
    playText: document.getElementById('asmr-play-text'),
    nextBtn: document.getElementById('asmr-next'),
    modeBtn: document.getElementById('asmr-mode'),
    modeLabel: document.getElementById('asmr-mode-label'),
    rateBtn: document.getElementById('asmr-rate'),
    rateLabel: document.getElementById('asmr-rate-label'),
    muteBtn: document.getElementById('asmr-mute'),
    muteLabel: document.getElementById('asmr-mute-label'),
    volume: document.getElementById('asmr-volume'),
    filterReadout: document.getElementById('asmr-filter-readout'),
    visibleSummary: document.getElementById('asmr-visible-summary'),
    tracklist: document.getElementById('asmr-tracklist'),
    fieldWaveBtn: document.getElementById('asmr-field-wave'),
    fieldConstBtn: document.getElementById('asmr-field-constellation'),
  };

  var REGISTER_RGB = {
    angry: [248, 113, 113],
    tease: [167, 139, 250],
    joy: [52, 211, 153],
    chain: [251, 191, 36],
    jensen: [163, 230, 53],
  };

  var RATES = [0.85, 1.0, 1.15];
  var MODES = [
    { key: 'seq', label: 'SEQ' },
    { key: 'one', label: 'ONE' },
    { key: 'shuf', label: 'SHUF' },
  ];

  var state = {
    manifest: null,
    audioBaseUrl: '/asmr/audio/',
    tracks: [],
    filtered: [],
    currentIndex: -1,
    filterReg: 'all',
    filterLang: 'all',
    modeIdx: 0,
    rateIdx: 1,
    isPlaying: false,
    isSeeking: false,
    lastVolume: 0.9,
    fieldMode: 'wave-lines',
    reducedMotion: !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches),
  };

  // === Web Audio API Analyser ===
  var audioCtx = null;
  var analyser = null;
  var freqData = null;
  var timeData = null;
  var smoothEnergy = 0;

  function ensureAudioGraph() {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(function () {});
      }
      return;
    }
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      audioCtx = new Ctx();
      var src = audioCtx.createMediaElementSource(els.audio);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.80;
      src.connect(analyser);
      analyser.connect(audioCtx.destination);
      freqData = new Uint8Array(analyser.frequencyBinCount);
      timeData = new Uint8Array(analyser.fftSize);
    } catch (_err) {
      audioCtx = null;
      analyser = null;
    }
  }

  function sampleAudioEnergy() {
    if (!analyser || !freqData || !timeData || !state.isPlaying) {
      smoothEnergy *= 0.88;
      if (smoothEnergy < 0.002) smoothEnergy = 0;
      return smoothEnergy;
    }
    analyser.getByteFrequencyData(freqData);
    analyser.getByteTimeDomainData(timeData);
    var sumSq = 0;
    for (var i = 0; i < timeData.length; i++) {
      var v = (timeData[i] - 128) / 128;
      sumSq += v * v;
    }
    var rms = Math.sqrt(sumSq / timeData.length);
    var target = Math.min(1, rms * 2.8);
    smoothEnergy += (target - smoothEnergy) * 0.25;
    return smoothEnergy;
  }

  // === Formatting Helpers ===
  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) return '0:00';
    var total = Math.round(sec);
    var m = Math.floor(total / 60);
    var s = total % 60;
    return m + ':' + (s < 10 ? '0' + s : '' + s);
  }

  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function resolveAudioUrl(track) {
    var base = state.audioBaseUrl || '/asmr/audio/';
    if (base.charAt(base.length - 1) !== '/') base += '/';
    return base + encodeURIComponent(track.file);
  }

  function getActiveRegisterRgb() {
    var tr = state.tracks[state.currentIndex];
    if (tr && REGISTER_RGB[tr.register]) return REGISTER_RGB[tr.register];
    return REGISTER_RGB.tease;
  }

  // === Quote Renderer (Single vs Multi-Tweet Chain) ===
  function renderQuoteBox(track) {
    els.quoteScroll.innerHTML = '';
    els.quoteScroll.scrollTop = 0;

    if (track.is_chain && Array.isArray(track.tweets) && track.tweets.length > 0) {
      els.nowThread.textContent = 'THREAD · ' + track.tweets.length + ' TWEETS';
      els.nowThread.classList.remove('is-hidden');

      els.chainTitle.textContent = (track.title || track.id) + (track.time_label ? ' · ' + track.time_label : '');
      els.chainArc.textContent = track.arc || '';
      els.chainHead.classList.remove('is-hidden');

      var wrap = document.createElement('div');
      wrap.className = 'asmr-chain-list';
      track.tweets.forEach(function (tw) {
        var p = document.createElement('p');
        p.className = 'asmr-chain-part';

        var idxSpan = document.createElement('span');
        idxSpan.className = 'asmr-chain-idx';
        idxSpan.textContent = '[' + tw.part + '/' + tw.total + ']';

        p.appendChild(idxSpan);
        p.appendChild(document.createTextNode(tw.text));
        wrap.appendChild(p);
      });
      els.quoteScroll.appendChild(wrap);
      els.nowId.textContent = track.id + ' · ' + track.tweets.length + ' tweets · ' + formatTime(track.duration_s);
      els.nowUrl.textContent = '↗ THREAD ON X';
    } else {
      els.nowThread.classList.add('is-hidden');
      els.chainHead.classList.add('is-hidden');

      var pSingle = document.createElement('p');
      pSingle.className = 'asmr-quote-text';
      pSingle.id = 'asmr-now-text';
      pSingle.textContent = track.text;
      els.quoteScroll.appendChild(pSingle);

      els.nowId.textContent = track.id + ' · ' + formatTime(track.duration_s);
      els.nowUrl.textContent = '↗ SOURCE ON X';
    }
    els.nowUrl.href = track.url;
  }

  // === Player Logic ===
  function updatePlayUI() {
    if (state.isPlaying) {
      els.deck.classList.add('is-playing');
      els.playIcon.textContent = '⏸';
      els.playText.textContent = 'PAUSE';
      els.statusText.textContent = 'PLAYING';
    } else {
      els.deck.classList.remove('is-playing');
      els.playIcon.textContent = '▶';
      els.playText.textContent = 'PLAY';
      els.statusText.textContent = els.audio.currentTime > 0 ? 'PAUSED' : 'READY';
    }
    renderTracklistActiveState();
  }

  function updateSeekUI() {
    var dur = isFinite(els.audio.duration) && els.audio.duration > 0
      ? els.audio.duration
      : (state.tracks[state.currentIndex] ? state.tracks[state.currentIndex].duration_s : 0);
    var cur = els.audio.currentTime || 0;
    var pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
    if (!state.isSeeking) {
      els.seek.value = String(Math.round(pct * 10));
    }
    els.seekFill.style.width = pct.toFixed(2) + '%';
    els.timeCurrent.textContent = formatTime(cur);
    els.timeTotal.textContent = formatTime(dur);
  }

  function loadTrack(globalIndex, autoplay) {
    if (globalIndex < 0 || globalIndex >= state.tracks.length) return;
    var track = state.tracks[globalIndex];
    state.currentIndex = globalIndex;

    els.deck.setAttribute('data-register', track.register);
    els.trackCounter.textContent = pad2(track.index) + ' / ' + pad2(state.tracks.length);
    els.nowReg.textContent = track.register.toUpperCase();
    els.nowReg.setAttribute('data-reg', track.register);
    els.nowLang.textContent = track.lang.toUpperCase();
    renderQuoteBox(track);

    els.audio.src = resolveAudioUrl(track);
    els.audio.playbackRate = RATES[state.rateIdx];
    els.audio.load();

    els.seek.value = '0';
    els.seekFill.style.width = '0%';
    els.timeCurrent.textContent = '0:00';
    els.timeTotal.textContent = formatTime(track.duration_s);

    if ('mediaSession' in navigator) {
      try {
        var author = app.getAttribute('data-author') || 'Kit Kyo';
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.is_chain
            ? '#' + pad2(track.index) + ' [' + track.register.toUpperCase() + '/' + track.tweet_count + 'T] ' + (track.title || track.id)
            : '#' + pad2(track.index) + ' [' + track.register.toUpperCase() + '/' + track.lang.toUpperCase() + ']',
          artist: author,
          album: author + ' の ASMR',
        });
      } catch (_e) {}
    }

    if (autoplay) {
      startPlayback();
    } else {
      state.isPlaying = false;
      updatePlayUI();
    }
  }

  function startPlayback() {
    if (state.currentIndex < 0 && state.tracks.length > 0) {
      loadTrack(0, false);
    }
    ensureAudioGraph();
    var p = els.audio.play();
    if (p && typeof p.then === 'function') {
      p.then(function () {
        state.isPlaying = true;
        updatePlayUI();
      }).catch(function () {
        state.isPlaying = false;
        els.statusText.textContent = 'TAP PLAY';
        updatePlayUI();
      });
    } else {
      state.isPlaying = true;
      updatePlayUI();
    }
  }

  function togglePlay() {
    if (state.currentIndex < 0) {
      if (state.filtered.length > 0) {
        loadTrack(state.filtered[0]._globalIdx, true);
      } else if (state.tracks.length > 0) {
        loadTrack(0, true);
      }
      return;
    }
    if (els.audio.paused) {
      startPlayback();
    } else {
      els.audio.pause();
      state.isPlaying = false;
      updatePlayUI();
    }
  }

  function stepTrack(delta, fromEnded) {
    var pool = state.filtered.length > 0 ? state.filtered : state.tracks;
    if (pool.length === 0) return;

    var mode = MODES[state.modeIdx].key;
    if (fromEnded && mode === 'one') {
      els.audio.currentTime = 0;
      startPlayback();
      return;
    }

    if (mode === 'shuf' && pool.length > 1) {
      var candidate = state.currentIndex;
      var guard = 0;
      while (candidate === state.currentIndex && guard < 12) {
        candidate = pool[Math.floor(Math.random() * pool.length)]._globalIdx;
        guard++;
      }
      loadTrack(candidate, true);
      return;
    }

    var pos = -1;
    for (var i = 0; i < pool.length; i++) {
      if (pool[i]._globalIdx === state.currentIndex) {
        pos = i;
        break;
      }
    }
    var nextPos = pos < 0 ? 0 : (pos + delta + pool.length) % pool.length;
    loadTrack(pool[nextPos]._globalIdx, true);
  }

  // === Filtering & Tracklist ===
  function applyFilters() {
    state.filtered = state.tracks.filter(function (t) {
      var okReg = state.filterReg === 'all' || t.register === state.filterReg;
      var okLang = state.filterLang === 'all' || t.lang === state.filterLang;
      return okReg && okLang;
    });

    els.filterReadout.textContent =
      'filter --register=' + state.filterReg +
      ' --lang=' + state.filterLang +
      ' :: ' + state.filtered.length + '/' + state.tracks.length + ' clips';

    els.visibleSummary.textContent = state.filtered.length + ' OF ' + state.tracks.length + ' CLIPS SHOWN';
    renderTracklist();
  }

  function renderTracklistActiveState() {
    var btns = els.tracklist.querySelectorAll('.asmr-track-btn');
    for (var i = 0; i < btns.length; i++) {
      var btn = btns[i];
      var gIdx = Number(btn.getAttribute('data-global-idx'));
      var isCur = gIdx === state.currentIndex;
      btn.classList.toggle('is-active', isCur);
      btn.setAttribute('aria-current', isCur ? 'true' : 'false');
      var st = btn.querySelector('.asmr-track-state');
      if (!st) continue;
      if (isCur && state.isPlaying) {
        st.innerHTML = '<span class="asmr-eq" aria-hidden="true"><i></i><i></i><i></i></span>';
      } else if (isCur) {
        st.textContent = '▶';
      } else {
        st.textContent = '';
      }
    }
  }

  function renderTracklist() {
    els.tracklist.innerHTML = '';
    if (state.filtered.length === 0) {
      var empty = document.createElement('li');
      empty.className = 'asmr-track-placeholder';
      empty.textContent = 'No clips match current filter.';
      els.tracklist.appendChild(empty);
      return;
    }

    var frag = document.createDocumentFragment();
    state.filtered.forEach(function (track) {
      var li = document.createElement('li');
      li.className = 'asmr-track-item';

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'asmr-track-btn';
      btn.setAttribute('data-global-idx', String(track._globalIdx));
      btn.setAttribute('data-track-id', track.id);
      btn.setAttribute('data-reg', track.register);

      var chev = document.createElement('span');
      chev.className = 'asmr-track-chevron';
      chev.setAttribute('aria-hidden', 'true');
      chev.textContent = '>';

      var num = document.createElement('span');
      num.className = 'asmr-track-num';
      num.textContent = pad2(track.index);

      var reg = document.createElement('span');
      reg.className = 'asmr-badge asmr-badge-reg';
      reg.setAttribute('data-reg', track.register);
      reg.textContent = track.register.toUpperCase();

      var col4 = document.createElement('span');
      if (track.is_chain) {
        col4.className = 'asmr-badge asmr-badge-len';
        col4.textContent = track.tweet_count + 'T';
      } else {
        col4.className = 'asmr-badge asmr-badge-lang';
        col4.textContent = track.lang.toUpperCase();
      }

      var ex = document.createElement('span');
      ex.className = 'asmr-track-excerpt';
      if (track.is_chain && track.title) {
        var tTag = document.createElement('span');
        tTag.className = 'asmr-track-title-tag';
        tTag.textContent = track.title + ' —';
        ex.appendChild(tTag);
        ex.appendChild(document.createTextNode(track.excerpt || ''));
      } else {
        ex.textContent = track.excerpt || track.text;
      }

      var dur = document.createElement('span');
      dur.className = 'asmr-track-dur';
      dur.textContent = formatTime(track.duration_s);

      var st = document.createElement('span');
      st.className = 'asmr-track-state';

      btn.appendChild(chev);
      btn.appendChild(num);
      btn.appendChild(reg);
      btn.appendChild(col4);
      btn.appendChild(ex);
      btn.appendChild(dur);
      btn.appendChild(st);

      btn.addEventListener('click', function () {
        if (track._globalIdx === state.currentIndex) {
          togglePlay();
        } else {
          loadTrack(track._globalIdx, true);
        }
      });

      li.appendChild(btn);
      frag.appendChild(li);
    });

    els.tracklist.appendChild(frag);
    renderTracklistActiveState();
  }

  // === Wire Controls ===
  els.playBtn.addEventListener('click', togglePlay);
  els.prevBtn.addEventListener('click', function () { stepTrack(-1, false); });
  els.nextBtn.addEventListener('click', function () { stepTrack(1, false); });

  els.modeBtn.addEventListener('click', function () {
    state.modeIdx = (state.modeIdx + 1) % MODES.length;
    els.modeLabel.textContent = MODES[state.modeIdx].label;
  });

  els.rateBtn.addEventListener('click', function () {
    state.rateIdx = (state.rateIdx + 1) % RATES.length;
    var r = RATES[state.rateIdx];
    els.audio.playbackRate = r;
    els.rateLabel.textContent = r.toFixed(r === 1 ? 1 : 2) + 'x';
  });

  els.volume.addEventListener('input', function () {
    var v = parseFloat(els.volume.value);
    els.audio.volume = v;
    els.audio.muted = v === 0;
    if (v > 0) state.lastVolume = v;
    els.muteLabel.textContent = els.audio.muted ? 'MUTE' : 'VOL';
  });

  els.muteBtn.addEventListener('click', function () {
    if (els.audio.muted || els.audio.volume === 0) {
      els.audio.muted = false;
      els.audio.volume = state.lastVolume > 0 ? state.lastVolume : 0.9;
      els.volume.value = String(els.audio.volume);
      els.muteLabel.textContent = 'VOL';
    } else {
      state.lastVolume = els.audio.volume;
      els.audio.muted = true;
      els.muteLabel.textContent = 'MUTE';
    }
  });

  els.seek.addEventListener('pointerdown', function () { state.isSeeking = true; });
  els.seek.addEventListener('pointerup', function () { state.isSeeking = false; });
  els.seek.addEventListener('input', function () {
    var dur = isFinite(els.audio.duration) && els.audio.duration > 0
      ? els.audio.duration
      : (state.tracks[state.currentIndex] ? state.tracks[state.currentIndex].duration_s : 0);
    var frac = Number(els.seek.value) / 1000;
    if (dur > 0) {
      els.seekFill.style.width = (frac * 100).toFixed(2) + '%';
      els.timeCurrent.textContent = formatTime(frac * dur);
    }
  });
  els.seek.addEventListener('change', function () {
    var dur = isFinite(els.audio.duration) && els.audio.duration > 0 ? els.audio.duration : 0;
    if (dur > 0) {
      els.audio.currentTime = (Number(els.seek.value) / 1000) * dur;
    }
    state.isSeeking = false;
    updateSeekUI();
  });

  els.audio.addEventListener('timeupdate', updateSeekUI);
  els.audio.addEventListener('loadedmetadata', updateSeekUI);
  els.audio.addEventListener('play', function () {
    state.isPlaying = true;
    updatePlayUI();
  });
  els.audio.addEventListener('pause', function () {
    state.isPlaying = false;
    updatePlayUI();
  });
  els.audio.addEventListener('ended', function () {
    stepTrack(1, true);
  });
  els.audio.addEventListener('error', function () {
    state.isPlaying = false;
    els.statusText.textContent = 'LOAD ERR';
    updatePlayUI();
  });

  var regBtns = app.querySelectorAll('[data-filter-reg]');
  regBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.filterReg = btn.getAttribute('data-filter-reg') || 'all';
      regBtns.forEach(function (b) {
        var on = b === btn;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      applyFilters();
    });
  });

  var langBtns = app.querySelectorAll('[data-filter-lang]');
  langBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.filterLang = btn.getAttribute('data-filter-lang') || 'all';
      langBtns.forEach(function (b) {
        var on = b === btn;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      applyFilters();
    });
  });

  function setFieldMode(mode) {
    state.fieldMode = mode;
    var isWave = mode === 'wave-lines';
    els.fieldWaveBtn.classList.toggle('is-active', isWave);
    els.fieldWaveBtn.setAttribute('aria-pressed', isWave ? 'true' : 'false');
    els.fieldConstBtn.classList.toggle('is-active', !isWave);
    els.fieldConstBtn.setAttribute('aria-pressed', !isWave ? 'true' : 'false');
    if (state.reducedMotion) drawSingleFrame();
  }

  els.fieldWaveBtn.addEventListener('click', function () { setFieldMode('wave-lines'); });
  els.fieldConstBtn.addEventListener('click', function () { setFieldMode('constellation'); });

  document.addEventListener('keydown', function (ev) {
    var tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || (ev.target && ev.target.isContentEditable)) {
      return;
    }
    if (ev.code === 'Space') {
      if (tag === 'button' || tag === 'a') return;
      ev.preventDefault();
      togglePlay();
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      if (ev.shiftKey) {
        stepTrack(1, false);
      } else if (isFinite(els.audio.duration)) {
        els.audio.currentTime = Math.min(els.audio.duration, (els.audio.currentTime || 0) + 5);
        updateSeekUI();
      }
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      if (ev.shiftKey) {
        stepTrack(-1, false);
      } else {
        els.audio.currentTime = Math.max(0, (els.audio.currentTime || 0) - 5);
        updateSeekUI();
      }
    } else if (ev.key === 'm' || ev.key === 'M') {
      els.muteBtn.click();
    } else if (ev.key === 'f' || ev.key === 'F') {
      setFieldMode(state.fieldMode === 'wave-lines' ? 'constellation' : 'wave-lines');
    }
  });

  // === 2D Canvas Pointer Fields (07 Wave Lines & 01 Constellation) ===
  var fCtx = els.fieldCanvas.getContext('2d');
  var sCtx = els.spectrumCanvas.getContext('2d');
  var fW = 800, fH = 290;
  var sW = 760, sH = 54;

  var pointer = {
    x: 400,
    y: 145,
    live: false,
    hoverAmt: 0,
    lastUserTs: 0,
  };

  var CONST_RINGS = 14;
  var CONST_SPOKES = 24;
  var constNodes = [];

  function buildConstellation(w, h) {
    constNodes = [];
    var cx = w * 0.5;
    var cy = h * 0.5;
    var maxR = Math.hypot(w, h) * 0.56;
    constNodes.push({ bx: cx, by: cy, sx: 0, sy: 0, vx: 0, vy: 0, phi: 0, ring: 0, spoke: 0 });
    var seed = 1337;
    function rand() {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    }
    for (var r = 1; r <= CONST_RINGS; r++) {
      var frac = r / CONST_RINGS;
      for (var s = 0; s < CONST_SPOKES; s++) {
        var ang = (s / CONST_SPOKES) * Math.PI * 2 + (r % 2) * (Math.PI / CONST_SPOKES);
        var rad = maxR * frac * (1 + (rand() - 0.5) * 0.18);
        constNodes.push({
          bx: cx + Math.cos(ang) * rad,
          by: cy + Math.sin(ang) * rad,
          sx: 0,
          sy: 0,
          vx: 0,
          vy: 0,
          phi: rand() * Math.PI * 2,
          ring: r,
          spoke: s,
        });
      }
    }
  }

  function resizeCanvases() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var fr = els.stage.getBoundingClientRect();
    fW = Math.max(240, Math.floor(fr.width));
    fH = Math.max(220, Math.floor(fr.height));
    els.fieldCanvas.width = Math.floor(fW * dpr);
    els.fieldCanvas.height = Math.floor(fH * dpr);
    fCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    buildConstellation(fW, fH);

    var sr = els.spectrumCanvas.parentElement.getBoundingClientRect();
    sW = Math.max(200, Math.floor(sr.width));
    sH = Math.max(44, Math.floor(sr.height));
    els.spectrumCanvas.width = Math.floor(sW * dpr);
    els.spectrumCanvas.height = Math.floor(sH * dpr);
    sCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  els.stage.addEventListener('pointermove', function (ev) {
    var rect = els.stage.getBoundingClientRect();
    pointer.x = ev.clientX - rect.left;
    pointer.y = ev.clientY - rect.top;
    pointer.live = true;
    pointer.lastUserTs = performance.now();
    els.ghost.classList.remove('on');
    els.pointerState.textContent = 'LIVE POINTER';
  });

  els.stage.addEventListener('pointerleave', function () {
    pointer.live = false;
  });

  function drawWaveLines(t, energy, rgb) {
    var colPitch = 32;
    var stepY = 4;
    var f = t * (1.2 + energy * 2.1);
    var g = 18 * (1 + 2.8 * pointer.hoverAmt + 2.6 * energy);

    fCtx.lineWidth = 1.05;
    for (var bx = -colPitch; bx <= fW + colPitch; bx += colPitch) {
      var distCol = Math.abs(bx - pointer.x);
      var proximity = Math.exp(-(distCol * distCol) / 28000);
      var alpha = 0.22 + proximity * 0.34 + energy * 0.32;
      fCtx.strokeStyle = 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + Math.min(0.88, alpha).toFixed(3) + ')';

      fCtx.beginPath();
      var prevX = 0, prevY = 0;
      var first = true;
      for (var y = -stepY; y <= fH + stepY; y += stepY) {
        var dxWave =
          g * Math.sin(0.015 * y + 0.006 * bx + f) +
          0.38 * g * Math.sin(0.024 * y + 0.0084 * bx + 1.5 * f + 1.1);
        var px = bx + dxWave;
        var py = y;
        var rx = px - pointer.x;
        var ry = py - pointer.y;
        var d2 = rx * rx + ry * ry;
        var d = Math.sqrt(d2) || 1;
        var rep = (58 + energy * 34) * Math.exp(-d2 / 24200);
        px += (rx / d) * rep;
        py += (ry / d) * rep * 0.35;

        if (first) {
          fCtx.moveTo(px, py);
          first = false;
        } else {
          var mx = (prevX + px) * 0.5;
          var my = (prevY + py) * 0.5;
          fCtx.quadraticCurveTo(prevX, prevY, mx, my);
        }
        prevX = px;
        prevY = py;
      }
      fCtx.lineTo(prevX, prevY);
      fCtx.stroke();
    }
  }

  function drawConstellation(t, energy, rgb) {
    var u = t * (0.75 + energy * 1.4);
    var breathe = 1 + energy * 0.06;
    var cx = fW * 0.5;
    var cy = fH * 0.5;
    var nLen = constNodes.length;
    var posX = new Float32Array(nLen);
    var posY = new Float32Array(nLen);

    for (var i = 0; i < nLen; i++) {
      var n = constNodes[i];
      var baseX = cx + (n.bx - cx) * breathe + 3.5 * Math.sin(1.1 * u + n.phi);
      var baseY = cy + (n.by - cy) * breathe + 3.5 * Math.cos(0.9 * u + 1.4 * n.phi);
      var px = baseX + n.sx;
      var py = baseY + n.sy;
      var dx = px - pointer.x;
      var dy = py - pointer.y;
      var d = Math.hypot(dx, dy);
      if (d > 0.001 && d < 90) {
        var push = (1 - d / 90) * (3.2 + energy * 3.0);
        n.vx += (dx / d) * push;
        n.vy += (dy / d) * push;
      }
      n.vx = (n.vx - 0.07 * n.sx) * 0.84;
      n.vy = (n.vy - 0.07 * n.sy) * 0.84;
      n.sx += n.vx;
      n.sy += n.vy;
      posX[i] = baseX + n.sx;
      posY[i] = baseY + n.sy;
    }

    function drawStrand(ia, ib) {
      var ax = posX[ia], ay = posY[ia];
      var bx = posX[ib], by = posY[ib];
      var mx = (ax + bx) * 0.5;
      var my = (ay + by) * 0.5;
      var mdx = pointer.x - mx;
      var mdy = pointer.y - my;
      var md2 = mdx * mdx + mdy * mdy;
      var pull = Math.exp(-md2 / (280 * 280));
      var cpx = mx + mdx * pull * (0.18 + energy * 0.14);
      var cpy = my + mdy * pull * (0.18 + energy * 0.14);
      var alpha = 0.11 + pull * 0.36 + energy * 0.22;
      fCtx.strokeStyle = 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + Math.min(0.80, alpha).toFixed(3) + ')';
      fCtx.beginPath();
      fCtx.moveTo(ax, ay);
      fCtx.quadraticCurveTo(cpx, cpy, bx, by);
      fCtx.stroke();
    }

    fCtx.lineWidth = 0.8;
    for (var r = 1; r <= CONST_RINGS; r++) {
      var ringStart = 1 + (r - 1) * CONST_SPOKES;
      for (var s = 0; s < CONST_SPOKES; s++) {
        var idx = ringStart + s;
        var nextS = ringStart + ((s + 1) % CONST_SPOKES);
        drawStrand(idx, nextS);
        if (r === 1) {
          drawStrand(0, idx);
        } else {
          drawStrand(idx - CONST_SPOKES, idx);
        }
      }
    }

    fCtx.fillStyle = 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + (0.45 + energy * 0.45).toFixed(2) + ')';
    for (var k = 0; k < nLen; k++) {
      fCtx.fillRect(posX[k] - 1, posY[k] - 1, 2, 2);
    }
  }

  function drawSpectrum(t, energy, rgb) {
    sCtx.clearRect(0, 0, sW, sH);
    var bars = 48;
    var padX = 10;
    var usableW = sW - padX * 2;
    var gap = 2;
    var barW = Math.max(2, (usableW - gap * (bars - 1)) / bars);
    var baseY = sH - 6;
    var maxH = sH - 22;

    for (var i = 0; i < bars; i++) {
      var val;
      if (analyser && freqData && state.isPlaying) {
        var bin = Math.min(freqData.length - 1, Math.floor((i / bars) * (freqData.length * 0.72)));
        val = freqData[bin] / 255;
      } else {
        val = 0.08 + 0.05 * Math.sin(t * 2.1 + i * 0.28) + 0.03 * Math.cos(t * 1.3 - i * 0.17);
      }
      var h = Math.max(2, val * maxH);
      var x = padX + i * (barW + gap);
      var y = baseY - h;
      var alpha = state.isPlaying ? (0.35 + val * 0.65) : 0.26;
      sCtx.fillStyle = 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + alpha.toFixed(3) + ')';
      sCtx.fillRect(x, y, barW, h);
    }
    els.rmsReadout.textContent = 'ENV ' + energy.toFixed(2);
  }

  function drawSingleFrame(nowMs) {
    var now = nowMs || performance.now();
    var t = now * 0.001;
    var energy = sampleAudioEnergy();
    var rgb = getActiveRegisterRgb();

    var idleMs = now - pointer.lastUserTs;
    var ghostActive = !pointer.live && (pointer.lastUserTs === 0 || idleMs > 2500);

    if (ghostActive && !state.reducedMotion) {
      pointer.x = fW * (0.5 + 0.30 * Math.sin(0.9 * t) * Math.cos(0.23 * t));
      pointer.y = fH * (0.5 + 0.28 * Math.sin(1.3 * t + 1.1));
      els.ghost.style.transform = 'translate3d(' + pointer.x.toFixed(1) + 'px,' + pointer.y.toFixed(1) + 'px,0)';
      els.ghost.classList.add('on');
      els.pointerState.textContent = 'GHOST ORBIT';
    }

    var targetHover = pointer.live ? 1 : (ghostActive ? 0.55 : 0.15);
    pointer.hoverAmt += (targetHover - pointer.hoverAmt) * 0.08;

    fCtx.clearRect(0, 0, fW, fH);
    if (state.fieldMode === 'constellation') {
      drawConstellation(t, energy, rgb);
    } else {
      drawWaveLines(t, energy, rgb);
    }
    drawSpectrum(t, energy, rgb);
  }

  function animate(nowMs) {
    drawSingleFrame(nowMs);
    window.requestAnimationFrame(animate);
  }

  // === Boot ===
  resizeCanvases();
  window.addEventListener('resize', resizeCanvases);
  els.audio.volume = state.lastVolume;

  if (state.reducedMotion) {
    drawSingleFrame(performance.now());
  } else {
    window.requestAnimationFrame(animate);
  }

  fetch(tracksUrl)
    .then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })
    .then(function (data) {
      state.manifest = data;
      state.audioBaseUrl = baseUrlOverride || data.audio_base_url || '/asmr/audio/';
      state.tracks = (data.tracks || []).map(function (t, i) {
        t._globalIdx = i;
        return t;
      });

      if (els.metaCount) els.metaCount.textContent = String(state.tracks.length);
      if (els.metaDuration && data.total_duration_s) {
        els.metaDuration.textContent = formatTime(data.total_duration_s);
      }

      var allCnt = app.querySelector('[data-count-reg="all"]');
      if (allCnt) allCnt.textContent = '(' + state.tracks.length + ')';
      if (data.counts && data.counts.register) {
        ['angry', 'tease', 'joy', 'chain', 'jensen'].forEach(function (k) {
          var el = app.querySelector('[data-count-reg="' + k + '"]');
          if (el && typeof data.counts.register[k] === 'number') {
            el.textContent = '(' + data.counts.register[k] + ')';
          }
        });
      }

      applyFilters();
      if (state.tracks.length > 0) {
        loadTrack(0, false);
        // Recalc canvas height once quote box renders
        resizeCanvases();
      }
    })
    .catch(function (err) {
      els.quoteScroll.textContent = 'Failed to load voice manifest (' + err.message + ').';
      els.statusText.textContent = 'MANIFEST ERR';
    });
})();

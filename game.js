// Blackjack — PewPlay
// Free play chips only (no real money). Six-deck shoe, dealer stands on soft 17,
// double down, split up to four hands, Blackjack pays 3 to 2.
// Two ways to play: Classic (chips saved between visits) and Practice (fresh chips + best-move tips).
// Plain script (no modules): works by opening index.html directly.
// Zero-bar HUD (Tank Duel standard, adapted): mode panel top-left, big
// Dealer/Chips/You scoreboard top-centre, red fullscreen + pause/sound
// top-right (also in the menu). Panels barely rounded, never pills.
(function () {
  'use strict';

  const GAME_ID = 'blackjack';
  const START_BANK = 1000;
  const CHIPS = [10, 25, 100, 500];
  const CHIP_COL = { 10: '#2563eb', 25: '#15803d', 100: '#161622', 500: '#c98a12' };
  const C = window.Cards;

  // colori del tavolo: due palette, cambiate col tema del sito
  const THEMES = {
    dark: { bg: '#241a10', bg2: '#171008', felt: '#175c3d', felt2: '#0f452c', feltLine: 'rgba(242,193,78,.35)', onFelt: '#ffffff', onFeltMuted: '#d7e6d2', tag: '#0b2c1e', wood: '#5d4023', wood2: '#4c3220', shoe: '#3d2812' },
    light: { bg: '#efe3cb', bg2: '#e2d2ae', felt: '#1f7a4f', felt2: '#16613d', feltLine: 'rgba(242,193,78,.45)', onFelt: '#ffffff', onFeltMuted: '#e6f2e2', tag: '#114631', wood: '#96683c', wood2: '#7a5230', shoe: '#6d4726' },
  };
  let COL = THEMES.dark;
  function applyTheme() {
    const t = (window.PewPlayTheme && window.PewPlayTheme.get()) || 'dark';
    COL = THEMES[t] || THEMES.dark;
  }
  applyTheme();
  window.addEventListener('pewplay-theme', applyTheme);

  const store = {
    get(k, d) { try { const v = localStorage.getItem(GAME_ID + ':' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(GAME_ID + ':' + k, JSON.stringify(v)); } catch (e) { /* blocked */ } },
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const fmt = n => Math.round(n).toLocaleString('en-US');

  // ── DOM ───────────────────────────────────────────
  const $ = id => document.getElementById(id);
  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  const overlay = $('overlay'), ovTitle = $('ov-title'), ovText = $('ov-text');
  const ovPrimary = $('ov-primary'), ovSecondary = $('ov-secondary');
  const startEl = $('start'), recordEl = $('record'), classicText = $('classic-text'), btnClassic = $('btn-classic');
  const btnPause = $('btn-pause'), btnSound = $('btn-sound'), btnFs = $('btn-fullscreen');
  const hudMode = $('hud-mode'), hudModeName = $('hud-mode-name'), hudModeSub = $('hud-mode-sub');
  const scoreEl = $('scoreboard'), sbDealer = $('sb-dealer'), sbYou = $('sb-you'), sbYouName = $('sb-you-name');
  const sbBank = $('sb-bank'), sbNote = $('sb-note');
  const bar = $('bar'), gBet = $('g-bet'), gPlay = $('g-play'), gResult = $('g-result');
  const chipBtns = Array.from(document.querySelectorAll('.chip'));
  const B = { clear: $('b-clear'), deal: $('b-deal'), hit: $('b-hit'), stand: $('b-stand'), double: $('b-double'), split: $('b-split'), next: $('b-next') };

  // ── state ─────────────────────────────────────────
  let W = 0, H = 0, dpr = 1;
  let state = 'menu';                 // menu | playing | paused | over
  let mode = 'classic';               // classic | practice
  let soundOn = store.get('sound', true);
  let bank = START_BANK, bet = 0, lastBet = 25, shoe = [], shoeCut = 0;
  let phase = 'bet', dealer = [], hands = [], active = 0, holeUp = false, queue = [], wait = 0;
  let msg = '', msgCol = '#fff';
  let stats = store.get('stats', { hands: 0, wins: 0, best: START_BANK });
  let ovActions = {};
  let pulse = 0;

  // ── sound ─────────────────────────────────────────
  let actx = null;
  function audio() {
    if (!soundOn) return null;
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { actx = new AC(); } catch (e) { return null; }
    }
    if (actx.state === 'suspended') actx.resume();
    return actx;
  }
  function tone(f, dur, type, vol, delay) {
    const a = audio(); if (!a) return;
    const t = a.currentTime + (delay || 0);
    const o = a.createOscillator(), g = a.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.1, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function swish() {
    const a = audio(); if (!a) return;
    const len = Math.floor(a.sampleRate * 0.06), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    f.type = 'bandpass'; f.frequency.value = 3500; g.gain.value = 0.12;
    s.buffer = buf; s.connect(f).connect(g).connect(a.destination); s.start();
  }
  const sfx = {
    card: swish,
    chip(v) { tone(900 + v, 0.05, 'triangle', 0.1); tone(1200, 0.04, 'triangle', 0.06, 0.03); },
    click() { tone(660, 0.04, 'sine', 0.05); },
    no() { tone(170, 0.08, 'square', 0.05); },
    bust() { tone(200, 0.2, 'sawtooth', 0.07); },
    win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, 'triangle', 0.11, i * 0.09)); },
    lose() { [392, 330, 262].forEach((f, i) => tone(f, 0.28, 'sine', 0.09, i * 0.12)); },
    push() { tone(440, 0.15, 'sine', 0.08); },
  };

  // ── cards & rules ─────────────────────────────────
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function newShoe() {
    shoe = [];
    for (let d = 0; d < 6; d++) for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) shoe.push({ r, s });
    shuffle(shoe);
    shoeCut = Math.floor(shoe.length * 0.25);
  }
  const value = c => (c.r === 1 ? 11 : Math.min(10, c.r));
  function total(cards) {
    let t = 0, aces = 0;
    for (const c of cards) { t += value(c); if (c.r === 1) aces++; }
    while (t > 21 && aces) { t -= 10; aces--; }
    return { t, soft: aces > 0 };
  }
  const isBJ = cards => cards.length === 2 && total(cards).t === 21;

  // ── flow ──────────────────────────────────────────
  function save() {
    if (mode !== 'classic') return;
    store.set('bank', bank);
    stats.best = Math.max(stats.best, bank);
    store.set('stats', stats);
  }
  function startGame(m, fresh) {
    mode = m;
    bank = m === 'classic' && !fresh ? store.get('bank', START_BANK) : START_BANK;
    if (bank < CHIPS[0]) bank = START_BANK;
    if (m === 'classic') save();
    lastBet = store.get('lastBet', 25);
    newShoe();
    state = 'playing';
    hideOverlay();
    bar.classList.remove('hidden');
    toBetting();
    resize();
  }
  function toBetting() {
    phase = 'bet'; dealer = []; hands = []; active = 0; holeUp = false; queue = []; wait = 0; bet = 0;
    msg = 'Place your bet'; msgCol = COL.onFelt;
    if (shoe.length < shoeCut) { newShoe(); msg = 'New shoe shuffled · place your bet'; swish(); }
    if (bank < CHIPS[0]) { outOfChips(); return; }
    syncBar();
  }
  function addChip(v) {
    if (state !== 'playing' || phase !== 'bet') return;
    if (bet + v > bank) { msg = 'Not enough chips'; sfx.no(); return; }
    bet += v; msg = 'Place your bet';
    sfx.chip(v);
    syncBar();
  }
  function clearBet() { if (phase !== 'bet' || !bet) return; bet = 0; sfx.click(); syncBar(); }
  function deal() {
    if (state !== 'playing' || phase !== 'bet') return;
    if (!bet) { if (lastBet <= bank) bet = lastBet; else { msg = 'Choose a bet first'; sfx.no(); return; } }
    bank -= bet; lastBet = bet; store.set('lastBet', bet);
    hands = [{ cards: [], bet, done: false }];
    dealer = []; active = 0; holeUp = false;
    phase = 'dealing';
    queue = [() => draw1(hands[0].cards), () => draw1(dealer), () => draw1(hands[0].cards), () => draw1(dealer, true), afterDeal];
    wait = 0.05; bet = 0; msg = '';
    syncBar();
  }
  function draw1(cards, hole) {
    const c = shoe.pop();
    c.t = 0; c.hole = !!hole;
    cards.push(c);
    sfx.card();
  }
  function afterDeal() {
    if (isBJ(hands[0].cards) || isBJ(dealer)) { holeUp = true; settle(); return; }
    phase = 'play';
    msg = dealer[0].r === 1 ? 'Dealer shows an Ace' : '';
    syncBar();
  }
  function canDouble() { const h = hands[active]; return phase === 'play' && !!h && h.cards.length === 2 && bank >= h.bet; }
  function canSplit() {
    const h = hands[active];
    return phase === 'play' && hands.length < 4 && !!h && h.cards.length === 2 && Math.min(10, h.cards[0].r) === Math.min(10, h.cards[1].r) && bank >= h.bet;
  }
  function hit() {
    if (state !== 'playing' || phase !== 'play') return;
    const h = hands[active];
    draw1(h.cards);
    const t = total(h.cards).t;
    if (t > 21) { h.done = true; h.bust = true; sfx.bust(); nextHand(); }
    else if (t === 21) { h.done = true; nextHand(); }
    syncBar();
  }
  function stand() { if (state !== 'playing' || phase !== 'play') return; hands[active].done = true; sfx.click(); nextHand(); syncBar(); }
  function double() {
    if (state !== 'playing' || !canDouble()) return;
    const h = hands[active];
    bank -= h.bet; h.bet *= 2; h.doubled = true;
    draw1(h.cards);
    h.done = true; if (total(h.cards).t > 21) { h.bust = true; sfx.bust(); }
    nextHand(); syncBar();
  }
  function split() {
    if (state !== 'playing' || !canSplit()) return;
    const h = hands[active];
    bank -= h.bet;
    const second = { cards: [h.cards.pop()], bet: h.bet, done: false };
    hands.splice(active + 1, 0, second);
    draw1(h.cards);
    const c = shoe.pop(); c.t = 0; second.cards.push(c);
    // assi divisi: una sola carta ciascuno
    if (h.cards[0].r === 1) { h.done = true; second.done = true; }
    else { if (total(h.cards).t === 21) h.done = true; if (total(second.cards).t === 21) second.done = true; }
    nextHand(); syncBar();
  }
  function nextHand() {
    while (active < hands.length && hands[active].done) active++;
    if (active < hands.length) return;
    phase = 'dealer';
    holeUp = true;
    queue = [];
    if (!hands.every(h => h.bust)) {
      const step = () => {
        const d = total(dealer);
        if (d.t < 17 || (d.t === 17 && d.soft)) { draw1(dealer); queue.push(step); } else queue.push(settle);
      };
      queue.push(step);
    } else queue.push(settle);
    wait = 0.6;
  }
  function settle() {
    phase = 'result';
    const d = total(dealer).t, dBJ = isBJ(dealer);
    let net = 0;
    for (const h of hands) {
      const t = total(h.cards).t, bj = isBJ(h.cards) && hands.length === 1;
      let win = 0;
      if (h.bust) win = 0;
      else if (bj && !dBJ) win = h.bet * 2.5;
      else if (dBJ && !bj) win = 0;
      else if (bj && dBJ) win = h.bet;
      else if (d > 21 || t > d) win = h.bet * 2;
      else if (t === d) win = h.bet;
      h.result = win > h.bet ? (bj && !dBJ ? 'BLACKJACK' : 'WIN') : win === h.bet ? 'PUSH' : h.bust ? 'BUST' : 'LOSE';
      bank += win; net += win - h.bet;
    }
    if (mode === 'classic') { stats.hands++; if (net > 0) stats.wins++; }
    save();
    if (net > 0) { msg = 'You win ' + fmt(net) + '!'; sfx.win(); pulse = 1; }
    else if (net === 0) { msg = 'Push · bet returned'; sfx.push(); }
    else { msg = (dBJ ? 'Dealer has Blackjack · ' : 'You lose ') + (dBJ ? '−' + fmt(-net) : fmt(-net)); sfx.lose(); }
    syncBar();
  }
  function outOfChips() {
    state = 'over';
    bar.classList.add('hidden');
    const best = mode === 'classic' ? '\nBest: ' + fmt(stats.best) + ' chips' : '';
    showActions('Game over', 'You ran out of chips.' + best, 'New 1,000 chips', () => startGame(mode, true), 'Main menu', openMenu);
  }

  // ── basic strategy (Practice tips) ────────────────
  function bestMove() {
    if (phase !== 'play') return null;
    const h = hands[active], up = value(dealer[0]);
    const cs = h.cards, t = total(cs), two = cs.length === 2;
    const dbl = canDouble(), spl = canSplit();
    if (spl) {
      const v = Math.min(10, cs[0].r);
      const yes = (cs[0].r === 1) || v === 8 ||
        (v === 9 && up !== 7 && up < 10) || (v === 7 && up <= 7) || (v === 6 && up <= 6) ||
        ((v === 2 || v === 3) && up <= 7) || (v === 4 && (up === 5 || up === 6));
      if (yes) return 'split';
    }
    if (t.soft && t.t < 21) {
      const s = t.t;
      if (s >= 20) return 'stand';
      if (s === 19) return two && dbl && up === 6 ? 'double' : 'stand';
      if (s === 18) { if (up <= 6) return two && dbl ? 'double' : 'stand'; return up <= 8 ? 'stand' : 'hit'; }
      if (s === 17) return up >= 3 && up <= 6 && dbl ? 'double' : 'hit';
      if (s >= 15) return up >= 4 && up <= 6 && dbl ? 'double' : 'hit';
      return up >= 5 && up <= 6 && dbl ? 'double' : 'hit';
    }
    const n = t.t;
    if (n >= 17) return 'stand';
    if (n >= 13) return up <= 6 ? 'stand' : 'hit';
    if (n === 12) return up >= 4 && up <= 6 ? 'stand' : 'hit';
    if (n === 11) return dbl ? 'double' : 'hit';
    if (n === 10) return up <= 9 && dbl ? 'double' : 'hit';
    if (n === 9) return up >= 3 && up <= 6 && dbl ? 'double' : 'hit';
    return 'hit';
  }

  // ── bottom bar ────────────────────────────────────
  function syncBar() {
    const inPlay = phase === 'play' || phase === 'dealing' || phase === 'dealer';
    gBet.classList.toggle('hidden', phase !== 'bet');
    gPlay.classList.toggle('hidden', !inPlay);
    gResult.classList.toggle('hidden', phase !== 'result');
    chipBtns.forEach(b => { b.disabled = bet + Number(b.dataset.chip) > bank; });
    B.clear.disabled = !bet;
    B.deal.disabled = !bet && lastBet > bank;
    B.deal.textContent = bet ? 'Deal ' + fmt(bet) : 'Deal ' + fmt(Math.min(lastBet, bank));
    const play = phase === 'play';
    B.hit.disabled = !play; B.stand.disabled = !play;
    B.double.disabled = !canDouble(); B.split.disabled = !canSplit();
    const tip = mode === 'practice' ? bestMove() : null;
    for (const k of ['hit', 'stand', 'double', 'split']) B[k].classList.toggle('tip', tip === k);
  }

  // ── view ──────────────────────────────────────────
  // Margini dal bordo (px CSS, come snake/blast-maze): tavolo e scritte a EDGE dai bordi, pulsanti a
  // CTRL_SIDE dai lati e CTRL_BOTTOM dal fondo, GAP tra pulsanti e tavolo; riga in alto (fiches) a HEAD_X dai
  // lati e HEAD_Y dall'alto, lontana dagli angoli arrotondati; più la zona sicura del telefono (SAFE).
  const EDGE = 14, CTRL_SIDE = 22, GAP = 12;
  const BTN = 52, SIDE_W = 148;   // altezza dei pulsanti; larghezza della colonna a destra (telefono in orizzontale)
  let SAFE = { t: 0, r: 0, b: 0, l: 0 }, safeEl = null, side = false;
  function readSafe() {
    if (!safeEl) {
      safeEl = document.createElement('div');
      safeEl.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
      document.body.appendChild(safeEl);
    }
    const cs = getComputedStyle(safeEl);
    SAFE = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
  }
  // spazio in alto per scoreboard/modo/pulsanti: misurato dal DOM, mai sovrapposto al tavolo
  const feltTop = () => {
    if (state === 'menu') return SAFE.t + 84;
    const r = scoreEl.getBoundingClientRect();
    return Math.max(r.bottom, SAFE.t + 70) + 12;
  };
  const bottomBarH = () => (H <= 520 && W >= 561 ? 10 + 48 + 16 : W <= 640 ? 12 + BTN * 2 + 10 + 20 : 14 + BTN + 24) + SAFE.b; // vedi .bar in style.css
  const cardH = (w, h) => Math.min(196, (h - 104) / 2, (w / 4.6) * 1.4);   // carte grandi, come in layout
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    readSafe();
    // pulsanti sotto il tavolo o (in orizzontale) in colonna a destra: tiene quella con le carte più grandi
    const top = feltTop(), fullW = W - SAFE.l - SAFE.r - EDGE * 2;
    const chBottom = cardH(fullW, H - top - bottomBarH());
    const chSide = W > H ? cardH(fullW + EDGE - CTRL_SIDE - SIDE_W - GAP, H - top - EDGE - SAFE.b) : -1;
    side = chSide > chBottom + 4;
    bar.classList.toggle('side', side);
  }
  function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
  function text(s, x, y, size, col, align, weight) {
    ctx.font = (weight || 700) + ' ' + size + 'px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillStyle = col; ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(s, x, y);
  }
  function tag(x, y, s, bg, fg) {
    ctx.font = '800 15px system-ui, -apple-system, "Segoe UI", sans-serif';
    const w = ctx.measureText(s).width + 22;
    rr(x - w / 2, y - 15, w, 30, 7); ctx.fillStyle = bg; ctx.fill();
    ctx.strokeStyle = 'rgba(242,193,78,.55)'; ctx.lineWidth = 1.5; ctx.stroke();
    text(s, x, y + 1, 15, fg, 'center', 800);
  }
  function chip(x, y, r, v) {
    ctx.fillStyle = CHIP_COL[v]; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = r * 0.14; ctx.setLineDash([r * 0.32, r * 0.32]);
    ctx.beginPath(); ctx.arc(x, y, r * 0.8, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  }
  function stack(x, y, amount, r) {
    let left = amount, k = 0;
    for (const v of [500, 100, 25, 10]) while (left >= v && k < 10) { chip(x, y - k * r * 0.28, r, v); left -= v; k++; }
  }
  const ease = t => 1 - Math.pow(1 - t, 3);

  function layout() {
    const top = feltTop(), x = SAFE.l + EDGE;
    const bottom = side ? H - SAFE.b - EDGE : H - bottomBarH();
    const w = side ? W - x - SAFE.r - CTRL_SIDE - SIDE_W - GAP : W - x - SAFE.r - EDGE;
    const felt = { x, y: top, w, h: Math.max(120, bottom - top) };
    const avail = felt.h;
    const ch = clamp(Math.min((avail - 104) / 2, (W / 4.6) * 1.4), 52, 196), cw = ch / 1.4;
    // banco e giocatore vicini al centro del panno (niente vuoto enorme sui telefoni alti)
    const gap = clamp(avail - 2 * ch - 20, 76, 230);
    const dealerY = felt.y + (avail - (2 * ch + gap)) / 2;
    const playerY = dealerY + ch + gap;
    return { felt, cw, ch, dealerY, playerY, midY: (dealerY + ch + playerY) / 2 };
  }
  function drawHand(cards, cx, y, cw, ch, hideHole, maxW) {
    const n = cards.length;
    const step = n > 1 ? Math.min(cw * 0.7, (maxW - cw) / (n - 1)) : 0;
    const x0 = cx - ((n - 1) * step + cw) / 2;
    const L = layout();
    cards.forEach((c, i) => {
      const t = ease(c.t === undefined ? 1 : c.t);
      const x = L.felt.x + L.felt.w - cw - 14 + (x0 + i * step - (L.felt.x + L.felt.w - cw - 14)) * t;
      const yy = L.felt.y + 10 + (y - L.felt.y - 10) * t;
      if (c.hole && hideHole) C.back(ctx, x, yy, cw, ch, '#a31621'); else C.face(ctx, x, yy, cw, ch, c);
    });
  }

  function draw() {
    syncHud();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // stanza calda a tutta pagina: niente bande vuote, il tavolo riempie lo spazio
    let gr = ctx.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, COL.bg); gr.addColorStop(1, COL.bg2);
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
    if (state === 'menu') return;
    const L = layout(), f = L.felt, CX = f.x + f.w / 2;
    // bordo in legno del tavolo, poi il panno verde con luce centrale
    rr(f.x - 10, f.y - 10, f.w + 20, f.h + 20, 30); ctx.fillStyle = COL.wood2; ctx.fill();
    rr(f.x - 6, f.y - 6, f.w + 12, f.h + 12, 27); ctx.fillStyle = COL.wood; ctx.fill();
    gr = ctx.createRadialGradient(CX, f.y + f.h * 0.42, 60, CX, f.y + f.h * 0.5, Math.max(f.w, f.h) * 0.72);
    gr.addColorStop(0, COL.felt); gr.addColorStop(1, COL.felt2);
    rr(f.x, f.y, f.w, f.h, 22); ctx.fillStyle = gr; ctx.fill();
    ctx.save(); rr(f.x, f.y, f.w, f.h, 22); ctx.clip();
    // trama leggera del panno
    ctx.fillStyle = 'rgba(255,255,255,.05)';
    for (let i = 0; i < 130; i++) ctx.fillRect(f.x + ((i * 173) % Math.max(1, f.w)), f.y + ((i * 97) % Math.max(1, f.h)), 3, 2);
    // arco dorato del tavolo e cerchi delle puntate
    ctx.strokeStyle = COL.feltLine; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(CX, L.midY - f.h * 0.62, f.w * 0.46, f.h * 0.78, 0, Math.PI * 0.18, Math.PI * 0.82); ctx.stroke();
    for (const fx of [0.22, 0.5, 0.78]) {
      ctx.beginPath(); ctx.arc(f.x + f.w * fx, L.playerY + L.ch + 6, Math.min(34, L.cw * 0.34), 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 2; ctx.stroke();
    }
    // sabot in alto a destra, dentro il panno
    C.back(ctx, f.x + f.w - L.cw * 0.72 - 18, f.y + 12, L.cw * 0.72, L.ch * 0.72, '#a31621');
    ctx.restore();
    rr(f.x + f.w - L.cw * 0.72 - 22, f.y + 12 + L.ch * 0.52, L.cw * 0.72 + 8, L.ch * 0.24, 8); ctx.fillStyle = COL.shoe; ctx.fill();
    // regole scritte sul panno, come sui tavoli veri (a sinistra, mai sotto le carte)
    if (f.w >= 560) {
      text('BLACKJACK PAYS 3 TO 2', f.x + 20, f.y + 28, 13, COL.onFeltMuted, 'left', 800);
      text('Dealer stands on soft 17', f.x + 20, f.y + 48, 12, COL.onFeltMuted, 'left', 600);
    }
    // banco
    if (dealer.length) {
      drawHand(dealer, CX, L.dealerY, L.cw, L.ch, !holeUp, f.w * 0.6);
      const d = total(holeUp ? dealer : [dealer[0]]);
      tag(CX, L.dealerY + L.ch + 20, 'Dealer ' + d.t + (d.t > 21 ? ' · bust' : ''), COL.tag, COL.onFelt);
    }
    // mani del giocatore
    if (hands.length) {
      const n = hands.length, span = f.w / n;
      const sc = n > 2 ? 0.78 : n > 1 ? 0.9 : 1;
      const cw = L.cw * sc, ch = L.ch * sc;
      hands.forEach((h, i) => {
        const cx = f.x + span * (i + 0.5);
        const y = L.playerY + (L.ch - ch);
        drawHand(h.cards, cx, y, cw, ch, false, span - 16);
        const t = total(h.cards);
        const label = h.result || ((t.soft && t.t < 21 ? 'Soft ' : '') + t.t);
        const isActive = phase === 'play' && i === active && !h.result;
        let bg = COL.tag, fg = COL.onFelt;
        if (h.result === 'WIN' || h.result === 'BLACKJACK') bg = '#15803d';
        else if (h.result === 'PUSH') bg = '#4b5563';
        else if (h.result) bg = '#b91c1c';
        else if (isActive) { bg = '#f2c14e'; fg = '#22301f'; }
        tag(cx, y - 20, label + ' · bet ' + fmt(h.bet), bg, fg);
      });
    }
    // puntata in fase di scelta
    if (phase === 'bet') {
      const r = clamp(L.cw * 0.3, 16, 28), y = L.midY + 30 + r;
      if (bet) {
        ctx.font = '800 19px system-ui, sans-serif';
        const tw = ctx.measureText('Bet ' + fmt(bet)).width, x0 = CX - (2 * r + 12 + tw) / 2;
        stack(x0 + r, y + r * 0.4, bet, r);
        text('Bet ' + fmt(bet), x0 + 2 * r + 12, y, 19, COL.onFelt, 'left', 800);
      } else text(side ? 'Tap the chips' : 'Tap the chips below', CX, y, 16, COL.onFeltMuted, 'center', 700);
    }
    // messaggio / consiglio: targhetta rettangolare, mai pillola
    const tip = mode === 'practice' ? bestMove() : null;
    if (msg) {
      const sz = Math.round(clamp(Math.min(W, H) * 0.045, 16, 27));
      const y = phase === 'bet' ? L.midY - 20 : L.midY;
      ctx.font = '900 ' + sz + 'px system-ui, sans-serif';
      const w = ctx.measureText(msg).width + 34;
      rr(CX - w / 2, y - sz * 0.95, w, sz * 1.9, 9); ctx.fillStyle = COL.tag; ctx.fill();
      ctx.strokeStyle = 'rgba(242,193,78,.6)'; ctx.lineWidth = 1.5; ctx.stroke();
      text(msg, CX, y + 1, sz * (1 + pulse * 0.08), COL.onFelt, 'center', 900);
    } else if (tip) {
      const label = 'Tip: ' + tip[0].toUpperCase() + tip.slice(1);
      ctx.font = '800 16px system-ui, sans-serif';
      const w = ctx.measureText(label).width + 28;
      rr(CX - w / 2, L.midY - 16, w, 32, 8); ctx.fillStyle = '#f2c14e'; ctx.fill();
      text(label, CX, L.midY + 1, 16, '#22301f', 'center', 800);
    }
  }
  // HUD nel DOM: modalità alto-sinistra, Dealer/Chips/You grandi alto-centro.
  let hudCache = '';
  function syncHud() {
    const inGame = state !== 'menu';
    hudMode.classList.toggle('hidden', !inGame);
    scoreEl.classList.toggle('hidden', !inGame);
    btnPause.classList.toggle('hidden', !inGame);
    if (!inGame) { hudCache = ''; return; }
    const dTxt = dealer.length ? String(total(holeUp ? dealer : [dealer[0]]).t) : '–';
    let yTxt = '–', yName = 'You';
    if (phase === 'bet') { yTxt = bet ? fmt(bet) : '–'; yName = 'Bet'; }
    else if (hands.length) {
      const h = hands[Math.min(active, hands.length - 1)];
      yTxt = String(total(h.cards).t);
      if (hands.length > 1) yName = 'Hand ' + (Math.min(active, hands.length - 1) + 1) + '/' + hands.length;
    }
    const key = [mode, dTxt, yTxt, yName, bank, phase].join('|');
    if (key === hudCache) return;
    hudCache = key;
    hudModeName.textContent = mode === 'practice' ? 'Practice' : 'Classic';
    hudModeSub.textContent = mode === 'practice' ? 'Tips on · pays 3 to 2' : 'Chips saved · pays 3 to 2';
    sbDealer.textContent = dTxt;
    sbYou.textContent = yTxt;
    sbYouName.textContent = yName;
    sbBank.textContent = fmt(bank);
    sbNote.textContent = mode === 'practice' ? 'practice' : 'just for fun';
  }

  // ── loop ──────────────────────────────────────────
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (state === 'playing') update(dt);
    draw();
    requestAnimationFrame(frame);
  }
  function update(dt) {
    for (const c of dealer.concat(...hands.map(h => h.cards))) c.t = Math.min(1, (c.t || 0) + dt * 4);
    pulse = Math.max(0, pulse - dt * 2);
    if (queue.length) { wait -= dt; if (wait <= 0) { const f = queue.shift(); f(); wait = 0.42; } }
  }

  // ── overlays ──────────────────────────────────────
  function showActions(title, txt, primary, onPrimary, secondary, onSecondary) {
    ovTitle.textContent = title;
    ovText.textContent = txt;
    ovPrimary.textContent = primary;
    ovSecondary.textContent = secondary || '';
    ovSecondary.classList.toggle('hidden', !secondary);
    ovActions = { primary: onPrimary, secondary: onSecondary };
    overlay.classList.remove('hidden');
  }
  function hideOverlay() { overlay.classList.add('hidden'); startEl.classList.add('hidden'); }
  function openMenu() {
    state = 'menu';
    overlay.classList.add('hidden');
    bar.classList.add('hidden');
    startEl.classList.remove('hidden');
    startEl.scrollTop = 0;
    stats = store.get('stats', { hands: 0, wins: 0, best: START_BANK });
    const saved = store.get('bank', START_BANK);
    const cont = saved !== START_BANK && saved >= CHIPS[0];
    btnClassic.textContent = cont ? 'Continue · ' + fmt(saved) + ' chips' : 'Play';
    classicText.textContent = cont ? 'Pick up where you left off. Your chips are saved between visits.' : 'Start with 1,000 chips. Your chips are saved between visits.';
    recordEl.textContent = stats.hands ? 'Best: ' + fmt(stats.best) + ' chips · hands won: ' + stats.wins + ' of ' + stats.hands : '';
  }
  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    showActions('Paused', fmt(bank) + ' chips' + (mode === 'practice' ? ' · practice' : ''), 'Resume', resume, 'Main menu', openMenu);
  }
  function resume() {
    if (state !== 'paused') return;
    state = 'playing';
    last = performance.now();
    overlay.classList.add('hidden');
  }
  function setSound(on) {
    soundOn = on; store.set('sound', on);
    btnSound.setAttribute('aria-pressed', String(on));
    btnSound.setAttribute('aria-label', on ? 'Sound on' : 'Sound off');
  }

  // ── input ─────────────────────────────────────────
  function press(btn, fn) { btn.addEventListener('click', e => { audio(); btn.blur(); fn(e); }); }
  chipBtns.forEach(b => press(b, () => addChip(Number(b.dataset.chip))));
  press(B.clear, clearBet);
  press(B.deal, deal);
  press(B.hit, hit);
  press(B.stand, stand);
  press(B.double, double);
  press(B.split, split);
  press(B.next, () => { if (phase === 'result') { sfx.click(); toBetting(); } });
  press($('btn-classic'), () => { sfx.click(); startGame('classic'); });
  press($('btn-practice'), () => { sfx.click(); startGame('practice'); });
  press(ovPrimary, () => { sfx.click(); ovActions.primary && ovActions.primary(); });
  press(ovSecondary, () => { sfx.click(); ovActions.secondary && ovActions.secondary(); });
  // ── fullscreen: pulsante rosso dentro il gioco, anche in menu ──
  // Safari iPhone non ha il fullscreen degli elementi: pulsante nascosto.
  // Se la richiesta viene rifiutata (iframe senza allowfullscreen) si nasconde.
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    const el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  press(btnFs, () => {
    try {
      let pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        const el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(() => btnFs.classList.add('hidden'));
    } catch (err) { btnFs.classList.add('hidden'); }
  });
  press(btnPause, () => { if (state === 'playing') pause(); else if (state === 'paused') resume(); });
  press(btnSound, () => setSound(!soundOn));
  for (const b of [btnPause, btnSound, btnFs]) b.addEventListener('pointerdown', e => e.stopPropagation());
  canvas.addEventListener('pointerdown', () => audio());
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  document.addEventListener('keydown', e => {
    const onButton = e.target && e.target.tagName === 'BUTTON';
    if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
      if (e.code === 'Escape' && fsElement()) return; // Esc esce dal fullscreen, niente pausa
      e.preventDefault();
      if (state === 'playing') pause(); else if (state === 'paused') resume();
      return;
    }
    if (!startEl.classList.contains('hidden')) return;          // schermata iniziale: tastiera ai pulsanti
    if (!overlay.classList.contains('hidden')) {
      if ((e.code === 'Enter' || e.code === 'Space') && !onButton) { e.preventDefault(); ovActions.primary && ovActions.primary(); }
      return;
    }
    if (state !== 'playing' || e.repeat) return;
    const k = e.code;
    const handled = ['Space', 'Enter', 'KeyH', 'KeyS', 'KeyD', 'KeyX', 'KeyC', 'Backspace', 'Digit1', 'Digit2', 'Digit3', 'Digit4'];
    if (!handled.includes(k)) return;
    e.preventDefault();                                          // Spazio/Invio non attivano i pulsanti a fuoco
    if (onButton) e.target.blur();
    audio();
    if (phase === 'bet') {
      const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(k);
      if (i >= 0) addChip(CHIPS[i]);
      else if (k === 'Space' || k === 'Enter') deal();
      else if (k === 'Backspace' || k === 'KeyC') clearBet();
    } else if (phase === 'play') {
      if (k === 'KeyH') hit(); else if (k === 'KeyS') stand(); else if (k === 'KeyD') double(); else if (k === 'KeyX') split();
    } else if (phase === 'result' && (k === 'Space' || k === 'Enter')) { sfx.click(); toBetting(); }
  });

  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('resize', resize);

  // ── start ─────────────────────────────────────────
  setSound(soundOn);
  resize();
  openMenu();
  requestAnimationFrame(t => { last = t; frame(t); });
})();

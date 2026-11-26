// ================================================================
//  BLACKJACK — PewPlay
//  @bg #0d3b2a
//  @accent #f2c14e
//  @files cards.js
//  Gettoni finti (nessun soldo vero). Sabot da 6 mazzi, il banco sta
//  sul 17 morbido, raddoppio, split, blackjack pagato 3:2.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store } = PP;
  const C = window.Cards;

  const GAME_ID = 'blackjack';
  const CHIPS = [10, 25, 100, 500];
  const CHIP_COL = { 10: '#3b82f6', 25: '#22a55a', 100: '#1c1f2b', 500: '#a33bd6' };

  let bank, bet, lastBet, shoe, phase, dealer, hands, active, msg, msgCol, holeUp, queue, wait;
  let btns = [], geo = {};
  let stats = { hands: 0, wins: 0, best: 1000 };

  // ── CARTE ───────────────────────────────────────
  function newShoe() {
    shoe = [];
    for (let d = 0; d < 6; d++) for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) shoe.push({ r, s });
    PP.shuffle(shoe);
    shoe.cut = Math.floor(shoe.length * 0.25);
  }
  const value = c => (c.r === 1 ? 11 : Math.min(10, c.r));
  function total(cards) {
    let t = 0, aces = 0;
    for (const c of cards) { t += value(c); if (c.r === 1) aces++; }
    while (t > 21 && aces) { t -= 10; aces--; }
    return { t, soft: aces > 0 };
  }
  const isBJ = cards => cards.length === 2 && total(cards).t === 21;

  // ── FLUSSO ──────────────────────────────────────
  function start() {
    bank = store.get('bank', 1000);
    if (bank < 10) bank = 1000;
    bet = 0; lastBet = store.get('lastBet', 25); newShoe();
    toBetting();
  }
  function toBetting() {
    phase = 'bet'; dealer = []; hands = []; active = 0; holeUp = false; queue = []; wait = 0;
    msg = bank < 10 ? 'Out of chips — the house gives you 1,000 more!' : 'Place your bet';
    msgCol = '#fff';
    if (bank < 10) { bank = 1000; save(); }
    if (shoe.length < shoe.cut) { newShoe(); msg = 'New shoe shuffled · Place your bet'; sfx.noise(0.4, 0.15, 3000); }
  }
  function save() { store.set('bank', bank); stats.best = Math.max(stats.best, bank); store.set('stats', stats); }

  function addChip(v) {
    if (phase !== 'bet') return;
    if (bet + v > bank) { msg = 'Not enough chips'; msgCol = '#ff8a8a'; sfx.tone(170, 0.08, 'square', 0.06); return; }
    bet += v; msg = 'Place your bet'; msgCol = '#fff';
    sfx.tone(900 + v, 0.05, 'triangle', 0.1); sfx.tone(1200, 0.04, 'triangle', 0.06, null, 0.03);
  }

  function deal() {
    if (phase !== 'bet') return;
    if (!bet) { if (lastBet <= bank) bet = lastBet; else { msg = 'Choose a bet first'; return; } }
    bank -= bet; lastBet = bet; store.set('lastBet', bet);
    hands = [{ cards: [], bet, done: false, doubled: false }];
    dealer = []; active = 0; holeUp = false;
    phase = 'dealing';
    queue = [() => draw1(hands[0].cards), () => draw1(dealer), () => draw1(hands[0].cards), () => draw1(dealer, true), afterDeal];
    wait = 0.05; bet = 0; msg = '';
  }
  function draw1(cards, hole) {
    const c = shoe.pop();
    c.t = 0; c.hole = !!hole;
    cards.push(c);
    sfx.noise(0.06, 0.12, 4000); sfx.tone(1400, 0.02, 'square', 0.03);
  }
  function afterDeal() {
    const h = hands[0];
    const dUp = dealer[0];
    if (isBJ(h.cards) || isBJ(dealer)) {
      holeUp = true;
      return settle();
    }
    phase = 'play';
    msg = dUp.r === 1 ? 'Dealer shows an Ace' : '';
  }

  // azioni
  function canDouble() { const h = hands[active]; return phase === 'play' && h && h.cards.length === 2 && bank >= h.bet; }
  function canSplit() { const h = hands[active]; return phase === 'play' && hands.length < 4 && h && h.cards.length === 2 && Math.min(10, h.cards[0].r) === Math.min(10, h.cards[1].r) && bank >= h.bet; }
  function hit() {
    if (phase !== 'play') return;
    const h = hands[active];
    draw1(h.cards);
    const t = total(h.cards).t;
    if (t > 21) { h.done = true; h.bust = true; sfx.tone(200, 0.2, 'sawtooth', 0.08, 120); PP.shake = 5; nextHand(); }
    else if (t === 21) { h.done = true; nextHand(); }
  }
  function stand() { if (phase !== 'play') return; hands[active].done = true; sfx.click(); nextHand(); }
  function double() {
    if (!canDouble()) return;
    const h = hands[active];
    bank -= h.bet; h.bet *= 2; h.doubled = true;
    draw1(h.cards);
    h.done = true; if (total(h.cards).t > 21) h.bust = true;
    nextHand();
  }
  function split() {
    if (!canSplit()) return;
    const h = hands[active];
    bank -= h.bet;
    const second = { cards: [h.cards.pop()], bet: h.bet, done: false };
    hands.splice(active + 1, 0, second);
    draw1(h.cards); second.cards.push(shoe.pop()); second.cards[1].t = 0;
    // assi divisi: una sola carta ciascuno
    if (h.cards[0].r === 1) { h.done = true; second.done = true; nextHand(); }
  }
  function nextHand() {
    while (active < hands.length && hands[active].done) active++;
    if (active < hands.length) return;
    phase = 'dealer';
    holeUp = true;
    const allBust = hands.every(h => h.bust);
    queue = [];
    if (!allBust) {
      const step = () => {
        const d = total(dealer);
        if (d.t < 17 || (d.t === 17 && d.soft)) { draw1(dealer); queue.push(step); }
        else queue.push(settle);
      };
      queue.push(step);
    } else queue.push(settle);
    wait = 0.6;
  }

  function settle() {
    phase = 'result';
    const d = total(dealer).t, dBJ = isBJ(dealer);
    let net = 0; const notes = [];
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
      notes.push(h.result);
    }
    stats.hands++; if (net > 0) stats.wins++;
    save();
    if (net > 0) { msg = `You win ${net}!`; msgCol = '#7dffb0'; sfx.win(); PP.burst(PP.W / 2, PP.H * 0.62, ['#f2c14e', '#fff', '#7dffb0'], 30, 300, 4, 1, 300); }
    else if (net === 0) { msg = 'Push — bet returned'; msgCol = '#fff'; sfx.chord([440, 440], 0.15); }
    else { msg = dBJ ? 'Dealer has Blackjack' : `You lose ${-net}`; msgCol = '#ff8a8a'; sfx.lose(); }
    wait = 0;
  }

  function update(dt) {
    for (const c of dealer.concat(...hands.map(h => h.cards))) c.t = Math.min(1, (c.t || 0) + dt * 4);
    if (queue.length) { wait -= dt; if (wait <= 0) { const f = queue.shift(); f(); wait = 0.42; } }
  }

  // ── DISEGNO ─────────────────────────────────────
  function chip(ctx, x, y, r, v, hl) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 3;
    PP.circle(x, y, r, CHIP_COL[v]);
    ctx.restore();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = r * 0.16; ctx.setLineDash([r * 0.35, r * 0.35]);
    ctx.beginPath(); ctx.arc(x, y, r * 0.86, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    PP.circle(x, y, r * 0.6, 'rgba(255,255,255,.92)');
    PP.text(String(v), x, y + 1, r * 0.5, CHIP_COL[v], 'center', 900);
    if (hl) { ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, r + 3, 0, 7); ctx.stroke(); }
  }
  function stackChips(ctx, x, y, amount, r) {
    let left = amount, k = 0;
    for (const v of [500, 100, 25, 10]) while (left >= v && k < 12) { chip(ctx, x, y - k * r * 0.22, r, v); left -= v; k++; }
  }

  function drawHand(ctx, cards, cx, y, cw, ch, hideHole) {
    const n = cards.length, step = Math.min(cw * 0.62, (PP.W * 0.42) / Math.max(1, n));
    const x0 = cx - ((n - 1) * step + cw) / 2;
    cards.forEach((c, i) => {
      const t = PP.easeOut(c.t || 1);
      const x = PP.lerp(PP.W - cw - 20, x0 + i * step, t), yy = PP.lerp(70, y, t);
      if (c.hole && hideHole) C.back(ctx, x, yy, cw, ch, '#b3263a'); else C.face(ctx, x, yy, cw, ch, c);
    });
    return { x0, w: (n - 1) * step + cw };
  }
  function badge(ctx, x, y, text, col = 'rgba(0,0,0,.55)', fg = '#fff') {
    ctx.font = `800 15px ${PP.FONT}`;
    const w = ctx.measureText(text).width + 18;
    PP.rr(x - w / 2, y - 14, w, 28, 14); ctx.fillStyle = col; ctx.fill();
    PP.text(text, x, y + 1, 15, fg, 'center', 800);
  }

  function draw(ctx, W, H) {
    const g = ctx.createRadialGradient(W / 2, H * 0.35, 30, W / 2, H * 0.5, Math.max(W, H) * 0.8);
    g.addColorStop(0, '#1b6b4a'); g.addColorStop(1, '#062418');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // arco del tavolo
    ctx.strokeStyle = 'rgba(242,193,78,.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(W / 2, H * 0.28, W * 0.46, H * 0.32, 0, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    const cw = clamp(Math.min(W / 6.5, H / 5.2), 54, 120), ch = cw * 1.4;
    const dealerY = Math.max(64, H * 0.08);
    const playerY = Math.max(dealerY + ch + 96, H * 0.5);
    const midY = (dealerY + ch + 34 + playerY - 36) / 2;   // fascia libera tra banco e giocatore
    if (bank === undefined || !msg || phase === 'bet') {
      const ty = bank === undefined ? H * 0.47 : midY - (phase === 'bet' && msg ? 34 : 8);
      PP.text('BLACKJACK PAYS 3 TO 2', W / 2, ty, Math.max(11, Math.min(W, H) * 0.022), 'rgba(242,193,78,.55)', 'center', 800);
      PP.text('Dealer stands on soft 17', W / 2, ty + 18, Math.max(10, Math.min(W, H) * 0.018), 'rgba(255,255,255,.35)', 'center', 600);
    }
    if (bank === undefined) return;
    // banco
    if (dealer.length) {
      drawHand(ctx, dealer, W / 2, dealerY, cw, ch, !holeUp);
      const d = total(holeUp ? dealer : [dealer[0]]);
      badge(ctx, W / 2, dealerY + ch + 18, `Dealer ${d.t}`);
    }
    // mani del giocatore
    if (hands.length) {
      const n = hands.length, span = W / n;
      hands.forEach((h, i) => {
        const cx = span * (i + 0.5);
        const scale = n > 2 ? 0.8 : 1;
        drawHand(ctx, h.cards, cx, playerY, cw * scale, ch * scale, false);
        const t = total(h.cards);
        const label = h.result ? h.result : `${t.soft && t.t < 21 ? 'Soft ' : ''}${t.t}`;
        const col = h.result === 'WIN' || h.result === 'BLACKJACK' ? '#22a55a' : h.result === 'PUSH' ? '#666' : h.result ? '#b3263a' : phase === 'play' && i === active ? '#f2c14e' : 'rgba(0,0,0,.55)';
        badge(ctx, cx, playerY - 20, label, col, phase === 'play' && i === active && !h.result ? '#1c1f2b' : '#fff');
        stackChips(ctx, cx + (cw * scale) * 0.9, playerY + ch * scale + 28, h.bet, 14);
      });
    }
    // fiches puntate in fase di puntata
    if (phase === 'bet' && bet) { stackChips(ctx, W / 2, playerY + ch * 0.5, bet, 22); PP.text(`Bet ${bet}`, W / 2, playerY + ch * 0.5 + 40, 16, '#fff', 'center', 800); }
    if (msg) PP.text(msg, W / 2, phase === 'bet' ? midY + 16 : midY, Math.max(16, Math.min(W, H) * 0.035), msgCol, 'center', 900);
    PP.drawFx();
    // saldo
    PP.text(`${bank.toLocaleString('en-US')}`, 16, 30, 22, '#f2c14e', 'left', 900);
    PP.text('chips · just for fun', 16, 52, 11, 'rgba(255,255,255,.55)', 'left', 600);

    // pulsanti
    btns = [];
    const bh = 50, by = H - bh - 14;
    if (phase === 'bet') {
      const r = clamp(W / 14, 24, 34), gap = 10;
      const totalW = CHIPS.length * (r * 2 + gap) - gap;
      CHIPS.forEach((v, i) => { const x = W / 2 - totalW / 2 + r + i * (r * 2 + gap), y = by - r - 16; btns.push({ n: `chip${v}`, x: x - r, y: y - r, w: r * 2, h: r * 2, chip: v }); chip(ctx, x, y, r, v, false); });
      const actions = [['Clear', bet > 0], ['Deal', bet > 0 || lastBet <= bank]];
      layoutBtns(ctx, actions, by, bh, W);
    } else if (phase === 'play') {
      const actions = [['Hit', true], ['Stand', true], ['Double', canDouble()], ['Split', canSplit()]];
      layoutBtns(ctx, actions, by, bh, W);
    } else if (phase === 'result') {
      layoutBtns(ctx, [['Next hand', true]], by, bh, W);
    }
  }
  function layoutBtns(ctx, actions, by, bh, W) {
    const gap = 8, bw = Math.min(130, (W - 24 - gap * (actions.length - 1)) / actions.length);
    const x0 = W / 2 - (actions.length * bw + (actions.length - 1) * gap) / 2;
    actions.forEach(([n, on], i) => {
      const b = { n, x: x0 + i * (bw + gap), y: by, w: bw, h: bh, on };
      btns.push(b);
      PP.rr(b.x, b.y, b.w, b.h, 14);
      const primary = n === 'Deal' || n === 'Hit' || n === 'Next hand';
      ctx.fillStyle = !on ? 'rgba(255,255,255,.08)' : primary ? '#f2c14e' : 'rgba(255,255,255,.16)'; ctx.fill();
      PP.text(n, b.x + b.w / 2, b.y + b.h / 2 + 1, 16, !on ? 'rgba(255,255,255,.3)' : primary ? '#1c1f2b' : '#fff', 'center', 800);
    });
  }

  // ── INPUT ───────────────────────────────────────
  function act(n) {
    if (n === 'Clear') { bet = 0; sfx.click(); }
    else if (n === 'Deal') deal();
    else if (n === 'Hit') hit();
    else if (n === 'Stand') stand();
    else if (n === 'Double') double();
    else if (n === 'Split') split();
    else if (n === 'Next hand') toBetting();
  }
  function pointerDown(p) {
    for (const b of btns) if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
      if (b.chip) addChip(b.chip); else if (b.on !== false) act(b.n);
      return;
    }
  }
  function keyDown(code) {
    if (phase === 'bet') { if (code === 'Space' || code === 'Enter') deal(); const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(code); if (i >= 0) addChip(CHIPS[i]); if (code === 'Backspace') bet = 0; }
    else if (phase === 'play') { if (code === 'KeyH' || code === 'Space') hit(); if (code === 'KeyS' || code === 'Enter') stand(); if (code === 'KeyD') double(); if (code === 'KeyX') split(); }
    else if (phase === 'result' && (code === 'Space' || code === 'Enter')) toBetting();
  }

  function demo(n) {
    start();
    bank = [0, 1250, 1480, 975][n];
    const mk = (r, s) => ({ r, s, t: 1 });
    if (n === 1) { phase = 'play'; dealer = [mk(10, 1), { ...mk(7, 0), hole: true }]; hands = [{ cards: [mk(9, 0), mk(2, 2), mk(10, 3)], bet: 50 }]; holeUp = false; msg = ''; }
    if (n === 2) { phase = 'result'; dealer = [mk(6, 2), mk(10, 0), mk(9, 1)]; holeUp = true; hands = [{ cards: [mk(1, 0), mk(13, 1)], bet: 100, result: 'BLACKJACK' }]; msg = 'You win 150!'; msgCol = '#7dffb0'; PP.burst(PP.W / 2, PP.H * 0.62, ['#f2c14e', '#fff', '#7dffb0'], 30, 200, 4, 2, 0); }
    if (n === 3) { phase = 'bet'; bet = 135; msg = 'Place your bet'; msgCol = '#fff'; }
    queue = [];
  }

  function icon(c, S) {
    const g = c.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S * 0.7);
    g.addColorStop(0, '#1f7a54'); g.addColorStop(1, '#062418');
    c.fillStyle = g; c.fillRect(0, 0, S, S);
    const w = S * 0.3, h = w * 1.4;
    c.save(); c.translate(S * 0.44, S * 0.52); c.rotate(-0.18); C.face(c, -w / 2, -h / 2, w, h, { r: 1, s: 0 }); c.restore();
    c.save(); c.translate(S * 0.58, S * 0.5); c.rotate(0.16); C.face(c, -w / 2, -h / 2, w, h, { r: 13, s: 1 }); c.restore();
  }

  PP.run({
    id: GAME_ID,
    title: 'Blackjack',
    intro: 'Beat the dealer by getting closer to 21 without going over.\nPlay with free chips — no real money, just for fun.',
    bestText: () => { const s = store.get('stats', { hands: 0, wins: 0, best: 1000 }); return s.hands ? `Chips: ${store.get('bank', 1000).toLocaleString('en-US')} · Best: ${s.best.toLocaleString('en-US')} · Hands won: ${s.wins}/${s.hands}` : ''; },
    pauseText: () => `Chips: ${bank}`,
    noPause: false,
    init() { stats = store.get('stats', { hands: 0, wins: 0, best: 1000 }); },
    start, update, draw, pointerDown, keyDown, demo, icon,
  });
})();

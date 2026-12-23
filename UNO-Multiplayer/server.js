const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  transports: ['websocket', 'polling'],
  perMessageDeflate: false,
  pingInterval: 10000,
  pingTimeout: 20000,
  cors: { origin: '*' }
});

app.use(express.static('public'));
app.get('/health', (_req, res) => res.status(200).send('OK'));

const LIGHT_COLORS = ['red', 'blue', 'green', 'yellow'];
const DARK_COLORS = ['pink', 'teal', 'orange', 'purple'];
const ANIMALS = ['🐼', '🦊', '🐸', '🦁', '🐧', '🐰', '🐯', '🐻'];

const rooms = new Map();
let globalEventSeq = 1;
const nextEventId = () => globalEventSeq++;

function genCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(code) ? genCode() : code;
}

function getUniqueAvatar(room, requested) {
  const used = new Set(room.players.map(p => p.avatar));
  if (requested && !used.has(requested)) return requested;
  return ANIMALS.find(a => !used.has(a)) || ANIMALS[room.players.length % ANIMALS.length];
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function cardPoints(card) {
  if (!card) return 0;
  if (card.color === 'wild') return 50;
  if (/^[0-9]$/.test(card.value)) return Number(card.value);
  return 20;
}

function buildDeck(mode) {
  if (mode === 'flip') {
    const lightSide = [];
    const darkSide = [];

    for (let i = 0; i < 4; i++) {
      const c = LIGHT_COLORS[i];
      const dc = DARK_COLORS[i];

      lightSide.push({ color: c, value: '0', label: '0', penalty: 0 });
      darkSide.push({ color: dc, value: '0', label: '0', penalty: 0 });

      for (let n = 1; n <= 9; n++) {
        for (let k = 0; k < 2; k++) {
          lightSide.push({ color: c, value: String(n), label: String(n), penalty: 0 });
          darkSide.push({ color: dc, value: String(n), label: String(n), penalty: 0 });
        }
      }

      for (let k = 0; k < 2; k++) {
        lightSide.push({ color: c, value: 'skip', label: '⊘', penalty: 0 });
        darkSide.push({ color: dc, value: 'skipAll', label: '⊘ALL', penalty: 0 });

        lightSide.push({ color: c, value: 'rev', label: '⇄', penalty: 0 });
        darkSide.push({ color: dc, value: 'rev', label: '⇄', penalty: 0 });

        lightSide.push({ color: c, value: '+1', label: '+1', penalty: 1 });
        darkSide.push({ color: dc, value: '+5', label: '+5', penalty: 5 });

        lightSide.push({ color: c, value: 'flip', label: 'FLIP', penalty: 0 });
        darkSide.push({ color: dc, value: 'flip', label: 'FLIP', penalty: 0 });
      }
    }

    for (let i = 0; i < 4; i++) {
      lightSide.push({ color: 'wild', value: 'wild', label: 'W', penalty: 0 });
      darkSide.push({ color: 'wild', value: 'wild', label: 'W', penalty: 0 });

      lightSide.push({ color: 'wild', value: 'wild+2', label: '+2', penalty: 2 });
      darkSide.push({ color: 'wild', value: 'wildColor', label: 'CLR', penalty: 0 });
    }

    // Shuffle both sides independently so light & dark cards are randomly paired
    shuffle(lightSide);
    shuffle(darkSide);

    const d = lightSide.map((light, idx) => ({ ...light, alt: darkSide[idx] }));
    return shuffle(d);
  }

  const d = [];
  for (let i = 0; i < 4; i++) {
    const c = LIGHT_COLORS[i];
    const dc = DARK_COLORS[i];
    const pair = (light, dark) => ({ ...light, alt: dark });

    d.push(pair({ color: c, value: '0', label: '0', penalty: 0 }, { color: dc, value: '0', label: '0', penalty: 0 }));
    for (let n = 1; n <= 9; n++) {
      for (let k = 0; k < 2; k++) {
        d.push(pair({ color: c, value: String(n), label: String(n), penalty: 0 }, { color: dc, value: String(n), label: String(n), penalty: 0 }));
      }
    }
    for (let k = 0; k < 2; k++) {
      d.push(pair({ color: c, value: 'skip', label: '⊘', penalty: 0 }, { color: dc, value: 'skipAll', label: '⊘ALL', penalty: 0 }));
      d.push(pair({ color: c, value: 'rev', label: '⇄', penalty: 0 }, { color: dc, value: 'rev', label: '⇄', penalty: 0 }));
      d.push(pair({ color: c, value: '+2', label: '+2', penalty: 2 }, { color: dc, value: '+2', label: '+2', penalty: 2 }));
    }
    if (mode === 'nomercy') {
      d.push({ color: c, value: 'discardAll', label: 'ALL', penalty: 0 });
      d.push({ color: c, value: 'discardAll', label: 'ALL', penalty: 0 });
      d.push({ color: c, value: 'skipAll', label: '⊘ALL', penalty: 0 });
      d.push({ color: c, value: '+4', label: '+4', penalty: 4 });
    }
  }
  for (let i = 0; i < 4; i++) {
    d.push({ color: 'wild', value: 'wild', label: 'W', penalty: 0, alt: { color: 'wild', value: 'wild', label: 'W', penalty: 0 } });
    d.push({ color: 'wild', value: 'wild+4', label: '+4', penalty: 4 });
    if (mode === 'nomercy') {
      d.push({ color: 'wild', value: 'wild+6', label: '+6', penalty: 6 });
      d.push({ color: 'wild', value: 'wild+10', label: '+10', penalty: 10 });
      d.push({ color: 'wild', value: 'rev+4', label: '⇄+4', penalty: 4 });
      d.push({ color: 'wild', value: 'roulette', label: 'CLR', penalty: 0 });
    }
  }
  return shuffle(d);
}

function getFace(room, card) {
  return (room.mode === 'flip' && room.flipSide === 'dark' && card.alt) ? card.alt : card;
}

function drawOne(room) {
  if (room.deck.length === 0) {
    if (room.discard.length <= 1) return null;
    const top = room.discard.pop();
    room.deck = shuffle(room.discard);
    room.discard = [top];
  }
  return room.deck.pop();
}

function drawUntilColor(room, player, color, maxLimit = 35) {
  let count = 0;
  while (count < maxLimit) {
    const c = drawOne(room);
    if (!c) break;
    player.hand.push(c);
    count++;
    const face = getFace(room, c);
    if (face.color === color) break;
  }
  return count;
}

function nextActiveIndex(room, fromIndex, steps = 1) {
  const n = room.players.length;
  let idx = fromIndex;
  for (let s = 0; s < steps; s++) {
    let safety = 0;
    do {
      idx = (idx + room.direction + n) % n;
      safety++;
    } while (room.players[idx].eliminated && safety <= n);
  }
  return idx;
}

function canPlayCard(room, card) {
  const f = getFace(room, card);
  if (room.pendingStack > 0) {
    if (room.mode === 'nomercy') return f.penalty > 0 && f.penalty >= room.pendingPenaltyType;
    if (room.mode === 'basic') {
      if (room.pendingPenaltyType === 2) return f.penalty === 2 || f.penalty === 4;
      if (room.pendingPenaltyType === 4) return f.penalty === 4;
      return false;
    }
    return false;
  }
  const top = getFace(room, room.discard[room.discard.length - 1]);
  return f.color === 'wild' || f.color === room.currentColor || f.value === top.value;
}

function getCurrentTurnLimitSec(room) {
  if (room.matchDurationSec > 0 && room.matchEndsAt) {
    const leftMs = room.matchEndsAt - Date.now();
    if (leftMs <= 60000) return 10;
  }
  return 20;
}

function resetTurnTimer(room) {
  room.hasDrawnThisTurn = false;
  if (room.turnTimer) { clearTimeout(room.turnTimer); room.turnTimer = null; }
  if (!room.started) {
    room.turnDurationSec = 20;
    room.turnEndsAt = null;
    return;
  }
  const limit = getCurrentTurnLimitSec(room);
  room.turnDurationSec = limit;
  room.turnEndsAt = Date.now() + limit * 1000;
  room.turnTimer = setTimeout(() => handleTurnTimeout(room.code), limit * 1000);
}

function clearTimers(room) {
  if (room.turnTimer) { clearTimeout(room.turnTimer); room.turnTimer = null; }
  if (room.matchTimer) { clearTimeout(room.matchTimer); room.matchTimer = null; }
}

function awardRoundPoints(room, winnerPlayer) {
  let pts = 0;
  room.players.forEach(p => {
    if (p.id === winnerPlayer.id) return;
    if (room.duoMode && winnerPlayer.team !== null && p.team === winnerPlayer.team) return;
    p.hand.forEach(c => { pts += cardPoints(getFace(room, c)); });
  });
  winnerPlayer.score = (winnerPlayer.score || 0) + pts;
  if (room.duoMode && winnerPlayer.team !== null) {
    const mate = room.players.find(p => p.team === winnerPlayer.team && p.id !== winnerPlayer.id);
    if (mate) mate.score = (mate.score || 0) + pts;
  }
  return pts;
}

function handleMatchTimeout(code) {
  const room = rooms.get(code);
  if (!room || !room.started) return;
  clearTimers(room);
  const alive = room.players.filter(p => !p.eliminated);
  alive.sort((a, b) => a.hand.length - b.hand.length);
  const winner = alive[0];
  const pts = awardRoundPoints(room, winner);
  room.winner = `TIME'S UP! ${winner.avatar} ${winner.name} WINS (+${pts} pts)!`;
  room.winnerMeta = { id: winner.id, name: winner.name, avatar: winner.avatar, points: pts, reason: "Time's Up — Fewest Cards", lastCard: null };
  room.lastLog = room.winner;
  room.started = false;
  room.pendingChallenge = null;
  room.pendingRoulette = null;
  broadcastState(room, { eventId: nextEventId(), type: 'win', winnerId: winner.id, lastCard: null, voice: 'win.mp3' });
}

// Maps every special card across Basic, Flip (Light/Dark), and No Mercy to its MP3 file
function getSpecialVoiceClip(mode, f) {
  if (f.value === 'skip') return 'skip.mp3';
  if (f.value === 'skipAll') return 'skip_all.mp3';
  if (f.value === 'rev') return 'reverse.mp3';
  if (f.value === '+1') return 'plus1.mp3';
  if (f.value === '+2' || f.value === 'wild+2') return 'plus2.mp3';
  if (f.value === '+4' || f.value === 'wild+4') return 'plus4.mp3';
  if (f.value === '+5') return 'plus5.mp3';
  if (f.value === 'wild+6') return 'plus6.mp3';
  if (f.value === 'wild+10') return 'plus10.mp3';
  if (f.value === 'rev+4') return 'rev_plus4.mp3';
  if (f.value === 'flip') return 'flip.mp3';
  if (f.value === 'discardAll') return 'discard_all.mp3';
  if (f.value === 'roulette') return 'roulette.mp3';
  if (f.value === 'wild' || f.value === 'wildColor') return 'wild.mp3';
  if (mode === 'nomercy' && f.value === '7') return 'swap7.mp3';
  if (mode === 'nomercy' && f.value === '0') return 'rotate0.mp3';
  return null;
}

function playCardInternal(room, player, cardIndex, chosenColor, swapTargetId, isAuto = false) {
  const card = player.hand[cardIndex];
  if (!card || !canPlayCard(room, card)) return false;

  const prevColor = room.currentColor;
  const hadPrevColor = player.hand.some(
    (c, i) => i !== cardIndex && getFace(room, c).color === prevColor
  );

  const wasChallenging = Boolean(room.pendingChallenge);
  room.pendingChallenge = null;
  room.hasDrawnThisTurn = false;

  const f = getFace(room, card);
  const activePool = (room.mode === 'flip' && room.flipSide === 'dark') ? DARK_COLORS : LIGHT_COLORS;
  const finalColor = f.color === 'wild'
    ? (chosenColor || activePool[Math.floor(Math.random() * activePool.length)])
    : f.color;

  const voiceClip = getSpecialVoiceClip(room.mode, f);
  player.hand.splice(cardIndex, 1);
  if (player.hand.length > 2) player.calledUno = false;

  const countPlayed = room.discard.length;
  const staggerX = ((countPlayed % 6) - 2.5) * 16;
  const staggerY = ((countPlayed % 3) - 1) * 9;
  const randRot = -22 + (countPlayed % 6) * 8;

  room.discard.push({ ...card, angle: randRot, ox: staggerX, oy: staggerY });
  room.currentColor = finalColor;

  const lastCardFace = { ...f };
  let step = 1;
  let anim = { eventId: nextEventId(), type: 'play', senderId: player.id, count: 1, voice: voiceClip, card: f };
  let msg = `${isAuto ? 'Auto: ' : ''}${player.avatar} ${player.name} played ${room.currentColor.toUpperCase()} ${f.label}`;

  if (f.value === 'flip' && room.mode === 'flip') {
    room.flipSide = room.flipSide === 'light' ? 'dark' : 'light';
    const pool = room.flipSide === 'dark' ? DARK_COLORS : LIGHT_COLORS;
    if (!pool.includes(room.currentColor)) room.currentColor = pool[0];
    msg += ` — FLIPPED TO ${room.flipSide.toUpperCase()}!`;
  } else if (f.value === 'roulette' && room.mode === 'nomercy') {
    const nextIdx = nextActiveIndex(room, room.turnIndex, 1);
    const target = room.players[nextIdx];
    room.turnIndex = nextIdx;
    room.pendingRoulette = { targetId: target.id, attackerId: player.id };
    room.lastLog = `${player.name} played COLOR ROULETTE! ${target.name} must pick a color!`;
    resetTurnTimer(room);
    broadcastState(room, anim);
    return true;
  } else if (f.value === 'rev+4' && room.mode === 'nomercy') {
    room.direction *= -1;
    room.pendingStack += 4;
    room.pendingPenaltyType = 4;
    msg += ` (Stack +${room.pendingStack})`;
  } else if (f.value === 'wildColor' && room.mode === 'flip') {
    const nextIdx = nextActiveIndex(room, room.turnIndex, 1);
    const target = room.players[nextIdx];
    room.turnIndex = nextIdx;
    room.pendingChallenge = {
      type: 'wildColor',
      chosenColor: finalColor,
      challengerId: target.id,
      attackerId: player.id,
      attackerHadPrevColor: hadPrevColor
    };
    room.lastLog = `${player.name} played WILD DRAW COLOR (${finalColor.toUpperCase()})! ${target.name} can Challenge or Accept.`;
    resetTurnTimer(room);
    broadcastState(room, anim);
    return true;
  } else if (f.penalty > 0) {
    if (room.mode === 'nomercy' || room.mode === 'basic') {
      const isFreshPlus4 = (f.value === 'wild+4' && room.pendingStack === 0 && !wasChallenging);
      room.pendingStack += f.penalty;
      room.pendingPenaltyType = f.penalty;

      if (isFreshPlus4 && room.mode === 'basic') {
        const nextIdx = nextActiveIndex(room, room.turnIndex, 1);
        const target = room.players[nextIdx];
        room.turnIndex = nextIdx;
        room.pendingChallenge = {
          type: 'wild+4',
          challengerId: target.id,
          attackerId: player.id,
          attackerHadPrevColor: hadPrevColor
        };
        room.lastLog = `${player.name} played WILD +4! ${target.name} can Challenge, Stack (+4), or Accept.`;
        resetTurnTimer(room);
        broadcastState(room, anim);
        return true;
      }
      msg += ` (Stack +${room.pendingStack})`;
    } else if (room.mode === 'flip' && f.value === 'wild+2') {
      const nextIdx = nextActiveIndex(room, room.turnIndex, 1);
      const target = room.players[nextIdx];
      room.turnIndex = nextIdx;
      room.pendingStack = 2;
      room.pendingPenaltyType = 2;
      room.pendingChallenge = {
        type: 'wild+2',
        challengerId: target.id,
        attackerId: player.id,
        attackerHadPrevColor: hadPrevColor
      };
      room.lastLog = `${player.name} played WILD +2! ${target.name} can Challenge or Accept.`;
      resetTurnTimer(room);
      broadcastState(room, anim);
      return true;
    } else {
      const target = room.players[nextActiveIndex(room, room.turnIndex, 1)];
      for (let i = 0; i < f.penalty; i++) {
        const c = drawOne(room);
        if (c) target.hand.push(c);
      }
      msg += ` — ${target.name} draws ${f.penalty}`;
      anim = { eventId: nextEventId(), type: 'draw', targetId: target.id, count: f.penalty, voice: voiceClip };
      step = 2;
    }
  } else if (f.value === 'skip') {
    step = 2;
    msg += ' — skipped next player!';
  } else if (f.value === 'skipAll') {
    step = 0;
    msg += ' — SKIPPED EVERYONE!';
  } else if (f.value === 'rev') {
    room.direction *= -1;
    msg += ' — direction reversed!';
  } else if (f.value === 'discardAll' && room.mode === 'nomercy') {
    const before = player.hand.length;
    player.hand = player.hand.filter(c => getFace(room, c).color !== f.color);
    msg += ` — dumped ${before - player.hand.length} extra ${f.color} card(s)!`;
  } else if (f.value === '0' && room.mode === 'nomercy') {
    const alive = room.players.filter(p => !p.eliminated);
    const hands = alive.map(p => p.hand);
    alive.forEach((p, i) => {
      const src = (i - room.direction + alive.length) % alive.length;
      p.hand = hands[src];
    });
    msg += ' — ALL HANDS ROTATED!';
  } else if (f.value === '7' && room.mode === 'nomercy') {
    const target = room.players.find(p => p.id === swapTargetId && !p.eliminated && p.id !== player.id)
      || room.players.find(p => !p.eliminated && p.id !== player.id);
    if (target) {
      const temp = player.hand;
      player.hand = target.hand;
      target.hand = temp;
      player.calledUno = false;
      target.calledUno = false;
      msg += ` — SWAPPED HANDS WITH ${target.name}!`;
    }
  }

  room.lastLog = msg;
  const isOver = checkEndConditions(room, player, lastCardFace);
  if (!isOver) {
    if (step > 0) room.turnIndex = nextActiveIndex(room, room.turnIndex, step);
    resetTurnTimer(room);
    broadcastState(room, anim);
  } else {
    clearTimers(room);
    broadcastState(room, { eventId: nextEventId(), type: 'win', winnerId: player.id, lastCard: lastCardFace, voice: 'win.mp3' });
  }
  return true;
}

function handleTurnTimeout(code) {
  const room = rooms.get(code);
  if (!room || !room.started) return;

  const player = room.players[room.turnIndex];
  if (!player || player.eliminated) {
    room.turnIndex = nextActiveIndex(room, room.turnIndex, 1);
    resetTurnTimer(room);
    return broadcastState(room);
  }

  if (room.pendingRoulette) {
    const target = room.players.find(p => p.id === room.pendingRoulette.targetId);
    const pool = (room.mode === 'flip' && room.flipSide === 'dark') ? DARK_COLORS : LIGHT_COLORS;
    const randColor = pool[Math.floor(Math.random() * pool.length)];
    room.pendingRoulette = null;
    room.currentColor = randColor;
    let drawn = 0;
    while (drawn < 35) {
      const c = drawOne(room);
      if (!c) break;
      target.hand.push(c);
      drawn++;
      if (target.hand.length >= 35 || getFace(room, c).color === randColor) break;
    }
    room.lastLog = `Auto-Roulette! ${target.name} picked ${randColor.toUpperCase()} and drew ${drawn}.`;
    if (!checkEndConditions(room)) {
      room.turnIndex = nextActiveIndex(room, room.turnIndex, 1);
      resetTurnTimer(room);
      return broadcastState(room, { eventId: nextEventId(), type: 'draw', targetId: target.id, count: drawn });
    }
    clearTimers(room);
    return broadcastState(room, { eventId: nextEventId(), type: 'win', winnerId: target.id, voice: 'win.mp3' });
  }

  const playableIdx = player.hand.findIndex(c => canPlayCard(room, c) && getFace(room, c).color !== 'wild');
  const anyPlayableIdx = playableIdx !== -1 ? playableIdx : player.hand.findIndex(c => canPlayCard(room, c));

  if (anyPlayableIdx !== -1 && !room.hasDrawnThisTurn) {
    const pool = (room.mode === 'flip' && room.flipSide === 'dark') ? DARK_COLORS : LIGHT_COLORS;
    const randColor = pool[Math.floor(Math.random() * pool.length)];
    playCardInternal(room, player, anyPlayableIdx, randColor, null, true);
    return;
  }

  if (room.pendingStack > 0) {
    const count = room.pendingStack;
    room.pendingChallenge = null;
    for (let i = 0; i < count; i++) {
      const c = drawOne(room);
      if (c) player.hand.push(c);
    }
    player.calledUno = false;
    room.lastLog = `Time out! ${player.name} absorbed +${count} cards.`;
    room.pendingStack = 0;
    room.pendingPenaltyType = 0;
    if (!checkEndConditions(room)) {
      room.turnIndex = nextActiveIndex(room, room.turnIndex, 1);
      resetTurnTimer(room);
      return broadcastState(room, { eventId: nextEventId(), type: 'draw', targetId: player.id, count });
    }
    clearTimers(room);
    return broadcastState(room, { eventId: nextEventId(), type: 'win', winnerId: player.id, voice: 'win.mp3' });
  }

  if (!room.hasDrawnThisTurn) {
    const drawn = drawOne(room);
    if (drawn) {
      player.hand.push(drawn);
      player.calledUno = false;
    }
  }
  room.lastLog = `Time out! ${player.name} passed.`;
  if (!checkEndConditions(room)) {
    room.turnIndex = nextActiveIndex(room, room.turnIndex, 1);
    resetTurnTimer(room);
    return broadcastState(room);
  }
  clearTimers(room);
  broadcastState(room, { eventId: nextEventId(), type: 'win', winnerId: player.id, voice: 'win.mp3' });
}

function broadcastState(room, eventAnim = null) {
  const now = Date.now();
  room.chatMessages = room.chatMessages.filter(m => now - m.ts < 2000);

  const recentDiscards = room.discard.slice(-6).map(c => ({
    ...getFace(room, c),
    angle: c.angle || 0,
    ox: c.ox || 0,
    oy: c.oy || 0
  }));

  room.players.forEach((p, idx) => {
    const publicPlayers = room.players.map((pl, i) => ({
      id: pl.id,
      name: pl.name,
      avatar: pl.avatar,
      cardCount: pl.hand.length,
      eliminated: pl.eliminated,
      offline: Boolean(pl.offline),
      score: pl.score || 0,
      team: pl.team,
      isHost: pl.id === room.hostId,
      isTurn: i === room.turnIndex,
      calledUno: pl.calledUno,
      canBeCaught: !pl.eliminated && pl.hand.length === 1 && !pl.calledUno && pl.id !== p.id,
      forgotUno: !pl.eliminated && pl.hand.length === 1 && !pl.calledUno,
      teammateHand: (room.duoMode && p.team !== null && pl.team === p.team && pl.id !== p.id)
        ? pl.hand.map(c => getFace(room, c))
        : null
    }));

    const isMyTurn = room.started && !p.eliminated && idx === room.turnIndex;
    const myPlayable = p.hand.map(c => isMyTurn && canPlayCard(room, c));
    const hasPlayable = myPlayable.some(Boolean);
    const mustDraw = isMyTurn && !room.pendingRoulette && (room.pendingStack > 0 || (!hasPlayable && !room.hasDrawnThisTurn));
    const canDraw = isMyTurn && !room.pendingRoulette &&
      (room.mode === 'nomercy' || room.pendingStack > 0 || !room.hasDrawnThisTurn);
    const canPass = isMyTurn && !room.pendingRoulette && room.pendingStack === 0 && room.hasDrawnThisTurn;
    const canCallUno = room.started && !p.eliminated && !p.calledUno &&
      ((isMyTurn && p.hand.length === 2) || p.hand.length === 1);
    const canCatchTarget = publicPlayers.find(pl => pl.canBeCaught) || null;

    const ch = room.pendingChallenge;
    const canStackInstead = room.mode === 'basic' && ch && ch.type === 'wild+4' && ch.challengerId === p.id && p.hand.some(c => canPlayCard(room, c));

    io.to(p.id).emit('state', {
      code: room.code,
      mode: room.mode,
      duoMode: room.duoMode,
      started: room.started,
      flipSide: room.flipSide,
      direction: room.direction,
      currentColor: room.currentColor,
      pendingStack: room.pendingStack,
      deckCount: room.deck.length,
      topCard: room.discard.length ? getFace(room, room.discard[room.discard.length - 1]) : null,
      recentDiscards,
      myHand: p.hand.map(c => getFace(room, c)),
      myPlayable,
      myIndex: idx,
      isMyTurn,
      mustDraw,
      canDraw,
      canPass,
      canCallUno,
      catchTargetId: canCatchTarget ? canCatchTarget.id : null,
      catchTargetName: canCatchTarget ? canCatchTarget.name : null,
      turnEndsAt: room.turnEndsAt,
      turnDurationSec: room.turnDurationSec || 20,
      matchEndsAt: room.matchEndsAt,
      matchDurationSec: room.matchDurationSec || 0,
      pendingChallenge: ch ? {
        type: ch.type || 'wild+4',
        chosenColor: ch.chosenColor || null,
        isChallenger: ch.challengerId === p.id,
        attackerName: room.players.find(x => x.id === ch.attackerId)?.name || 'Player',
        pendingStack: room.pendingStack,
        canStackInstead
      } : null,
      pendingRoulette: room.pendingRoulette ? {
        isTarget: room.pendingRoulette.targetId === p.id,
        attackerName: room.players.find(x => x.id === room.pendingRoulette.attackerId)?.name || 'Player'
      } : null,
      players: publicPlayers,
      currentTurnName: room.players[room.turnIndex]?.name || '',
      lastLog: room.lastLog,
      chatMessages: room.chatMessages,
      winner: room.winner,
      winnerMeta: room.winnerMeta || null,
      eventAnim
    });
  });
}

function checkEndConditions(room, _playedByPlayer = null, lastCardFace = null) {
  const alive = room.players.filter(p => !p.eliminated);
  const empty = alive.find(p => p.hand.length === 0);
  if (empty) {
    const pts = awardRoundPoints(room, empty);
    room.winner = room.duoMode && empty.team !== null
      ? `TEAM ${empty.team + 1} WINS (+${pts} pts)!`
      : `${empty.avatar} ${empty.name} WINS (+${pts} pts)!`;
    room.winnerMeta = {
      id: empty.id,
      name: room.duoMode && empty.team !== null ? `TEAM ${empty.team + 1}` : empty.name,
      avatar: empty.avatar,
      points: pts,
      reason: 'Emptied Hand!',
      lastCard: lastCardFace
    };
    room.started = false;
    room.pendingChallenge = null;
    room.pendingRoulette = null;
    clearTimers(room);
    return true;
  }
  if (room.mode === 'nomercy') {
    room.players.forEach(p => {
      if (!p.eliminated && p.hand.length >= 35) {
        p.eliminated = true;
        room.lastLog = `${p.name} hit 35 cards — MERCY KO!`;
      }
    });
    const remaining = room.players.filter(p => !p.eliminated);
    if (remaining.length === 1) {
      const pts = awardRoundPoints(room, remaining[0]);
      room.winner = `${remaining[0].avatar} ${remaining[0].name} WINS Last Standing (+${pts} pts)!`;
      room.winnerMeta = {
        id: remaining[0].id,
        name: remaining[0].name,
        avatar: remaining[0].avatar,
        points: pts,
        reason: 'Last Standing (No Mercy KO)',
        lastCard: null
      };
      room.started = false;
      room.pendingChallenge = null;
      room.pendingRoulette = null;
      clearTimers(room);
      return true;
    }
  }
  return false;
}

io.on('connection', (socket) => {
  socket.on('createRoom', ({ name, mode, avatar, matchMinutes, duoMode }) => {
    const code = genCode();
    const mins = [5, 8, 10].includes(Number(matchMinutes)) ? Number(matchMinutes) : 0;
    const room = {
      code,
      mode: ['basic', 'flip', 'nomercy'].includes(mode) ? mode : 'nomercy',
      duoMode: Boolean(duoMode),
      hostId: socket.id,
      started: false,
      hasDrawnThisTurn: false,
      matchDurationSec: mins * 60,
      matchEndsAt: null,
      matchTimer: null,
      turnDurationSec: 20,
      turnEndsAt: null,
      turnTimer: null,
      players: [{
        id: socket.id,
        name: name?.trim() || 'Host',
        avatar: avatar || ANIMALS[0],
        hand: [],
        eliminated: false,
        offline: false,
        disconnectTimer: null,
        calledUno: false,
        score: 0,
        team: null
      }],
      deck: [],
      discard: [],
      direction: 1,
      flipSide: 'light',
      currentColor: 'red',
      turnIndex: 0,
      pendingStack: 0,
      pendingPenaltyType: 0,
      pendingChallenge: null,
      pendingRoulette: null,
      chatMessages: [],
      lastLog: `Room ${code} created (${mins ? mins + ' min' : 'No timer'}${duoMode ? ', Duo Teams' : ''}).`,
      winner: null,
      winnerMeta: null
    };
    rooms.set(code, room);
    socket.join(code);
    broadcastState(room);
  });

  socket.on('joinRoom', ({ code, name, avatar }) => {
    const room = rooms.get(String(code || '').toUpperCase().trim());
    if (!room) return socket.emit('errorMsg', 'Room not found.');

    const cleanName = (name?.trim() || '').toLowerCase();
    const offlinePlayer = room.players.find(p => p.offline && p.name.toLowerCase() === cleanName);
    if (offlinePlayer) {
      if (offlinePlayer.disconnectTimer) {
        clearTimeout(offlinePlayer.disconnectTimer);
        offlinePlayer.disconnectTimer = null;
      }
      const oldId = offlinePlayer.id;
      offlinePlayer.id = socket.id;
      offlinePlayer.offline = false;
      if (room.hostId === oldId) room.hostId = socket.id;
      socket.join(room.code);
      room.lastLog = `${offlinePlayer.avatar} ${offlinePlayer.name} reconnected!`;
      return broadcastState(room);
    }

    if (room.started) return socket.emit('errorMsg', 'Game already started.');
    if (room.players.length >= 8) return socket.emit('errorMsg', 'Room is full (max 8 players).');

    const pickedAvatar = getUniqueAvatar(room, avatar);
    room.players.push({
      id: socket.id,
      name: name?.trim() || `Player ${room.players.length + 1}`,
      avatar: pickedAvatar,
      hand: [],
      eliminated: false,
      offline: false,
      disconnectTimer: null,
      calledUno: false,
      score: 0,
      team: null
    });
    room.lastLog = `${pickedAvatar} ${name || 'A player'} joined (${room.players.length}/8).`;
    socket.join(room.code);
    broadcastState(room);
  });

  socket.on('startGame', ({ code }) => {
    const room = rooms.get(code);
    if (!room || room.hostId !== socket.id) return;
    if (room.duoMode && ![4, 6, 8].includes(room.players.length)) {
      return socket.emit('errorMsg', 'Duo Mode requires exactly 4, 6, or 8 players.');
    }
    if (!room.duoMode && room.players.length < 3) {
      return socket.emit('errorMsg', 'Need at least 3 players to start.');
    }

    clearTimers(room);
    room.deck = buildDeck(room.mode);
    room.discard = [];
    room.flipSide = 'light';
    room.direction = 1;
    room.pendingStack = 0;
    room.pendingPenaltyType = 0;
    room.pendingChallenge = null;
    room.pendingRoulette = null;
    room.winner = null;
    room.winnerMeta = null;
    room.started = true;
    room.turnIndex = Math.floor(Math.random() * room.players.length);

    const teamCount = room.players.length / 2;
    room.players.forEach((p, i) => {
      p.eliminated = false;
      p.calledUno = false;
      p.hand = [];
      p.team = room.duoMode ? (i % teamCount) : null;
      for (let k = 0; k < 7; k++) p.hand.push(drawOne(room));
    });

    if (room.matchDurationSec > 0) {
      room.matchEndsAt = Date.now() + room.matchDurationSec * 1000;
      room.matchTimer = setTimeout(() => handleMatchTimeout(room.code), room.matchDurationSec * 1000);
    } else {
      room.matchEndsAt = null;
    }

    let first = drawOne(room);
    while (getFace(room, first).color === 'wild') {
      room.deck.unshift(first);
      first = drawOne(room);
    }
    first.angle = 0; first.ox = 0; first.oy = 0;
    room.discard.push(first);
    room.currentColor = getFace(room, first).color;
    room.lastLog = `Shuffling & dealing 7 cards… ${room.players[room.turnIndex].name} goes first!`;
    resetTurnTimer(room);
    broadcastState(room, { eventId: nextEventId(), type: 'shuffleDeal' });
  });

  socket.on('callUno', ({ code }) => {
    const room = rooms.get(code);
    if (!room || !room.started) return;
    const idx = room.players.findIndex(x => x.id === socket.id);
    const p = room.players[idx];
    if (!p || p.eliminated || p.calledUno) return;

    if (idx === room.turnIndex && p.hand.length === 2) {
      p.calledUno = true;
      room.lastLog = `${p.avatar} ${p.name} declared UNO!`;
      broadcastState(room, { eventId: nextEventId(), type: 'unoCall', playerId: p.id, voice: 'uno.mp3' });
    } else if (p.hand.length === 1) {
      p.calledUno = true;
      room.lastLog = `SNEAKY UNO! ${p.avatar} ${p.name} declared UNO before being caught!`;
      broadcastState(room, { eventId: nextEventId(), type: 'sneakyUno', playerId: p.id, voice: 'sneaky_uno.mp3' });
    }
  });

  socket.on('catchUno', ({ code, targetId }) => {
    const room = rooms.get(code);
    if (!room || !room.started) return;
    const catcher = room.players.find(x => x.id === socket.id);
    const target = targetId
      ? room.players.find(x => x.id === targetId && !x.eliminated && x.hand.length === 1 && !x.calledUno)
      : room.players.find(x => !x.eliminated && x.hand.length === 1 && !x.calledUno && x.id !== socket.id);
    if (!catcher || !target) return;

    for (let i = 0; i < 2; i++) {
      const c = drawOne(room);
      if (c) target.hand.push(c);
    }
    target.calledUno = false;
    room.lastLog = `${catcher.name} caught ${target.name} forgetting UNO! (+2 cards)`;
    checkEndConditions(room);
    broadcastState(room, { eventId: nextEventId(), type: 'catchLaugh', targetId: target.id, catcherId: catcher.id, voice: 'caught.mp3' });
  });

  socket.on('quickChat', ({ code, text }) => {
    const room = rooms.get(code);
    if (!room) return;
    const p = room.players.find(x => x.id === socket.id);
    if (!p) return;
    const clean = String(text || '').trim().slice(0, 60);
    if (!clean) return;
    room.chatMessages.push({
      id: Date.now() + Math.random(),
      senderId: p.id,
      sender: `${p.avatar} ${p.name}`,
      text: clean,
      ts: Date.now()
    });
    broadcastState(room);
    setTimeout(() => { if (rooms.has(code)) broadcastState(rooms.get(code)); }, 2050);
  });

  socket.on('sendGesture', ({ code, targetId, gesture }) => {
    const room = rooms.get(code);
    if (!room) return;
    const sender = room.players.find(p => p.id === socket.id);
    const target = room.players.find(p => p.id === targetId);
    if (!sender || !target) return;
    const allowed = ['egg', 'snow', 'pumpkin', 'bomb', 'duck', 'poop', 'mud', 'onion', 'love', 'like'];
    if (!allowed.includes(gesture)) return;
    io.to(code).emit('gestureEvent', { senderId: sender.id, targetId: target.id, gesture });
  });

  socket.on('resolveRoulette', ({ code, color }) => {
    const room = rooms.get(code);
    if (!room || !room.pendingRoulette) return;
    if (socket.id !== room.pendingRoulette.targetId) return;

    const target = room.players.find(x => x.id === room.pendingRoulette.targetId);
    room.pendingRoulette = null;
    room.currentColor = color;

    let drawn = 0;
    while (drawn < 35) {
      const c = drawOne(room);
      if (!c) break;
      target.hand.push(c);
      drawn++;
      if (target.hand.length >= 35 || getFace(room, c).color === color) break;
    }
    room.lastLog = `ROULETTE! ${target.name} picked ${color.toUpperCase()} and drew ${drawn} card(s)!`;
    if (!checkEndConditions(room)) {
      room.turnIndex = nextActiveIndex(room, room.turnIndex, 1);
      resetTurnTimer(room);
      return broadcastState(room, { eventId: nextEventId(), type: 'draw', targetId: target.id, count: drawn });
    }
    broadcastState(room, { eventId: nextEventId(), type: 'win', winnerId: target.id, voice: 'win.mp3' });
  });

  socket.on('resolveChallenge', ({ code, accept }) => {
    const room = rooms.get(code);
    if (!room || !room.pendingChallenge) return;
    const ch = room.pendingChallenge;
    if (socket.id !== ch.challengerId) return;

    const challenger = room.players.find(x => x.id === ch.challengerId);
    const attacker = room.players.find(x => x.id === ch.attackerId);
    room.pendingChallenge = null;

    let anim = null;

    if (ch.type === 'wildColor') {
      if (accept) {
        const cnt = drawUntilColor(room, challenger, ch.chosenColor, 35);
        anim = { eventId: nextEventId(), type: 'draw', targetId: challenger.id, count: cnt };
        room.lastLog = `${challenger.name} accepted Wild Draw Color and drew ${cnt} card(s) until ${ch.chosenColor.toUpperCase()}!`;
      } else if (ch.attackerHadPrevColor) {
        const cnt = drawUntilColor(room, attacker, ch.chosenColor, 35);
        anim = { eventId: nextEventId(), type: 'draw', targetId: attacker.id, count: cnt };
        room.lastLog = `CHALLENGE WON! ${attacker.name} had a matching color and drew ${cnt} card(s)!`;
      } else {
        const cnt = drawUntilColor(room, challenger, ch.chosenColor, 35) + 2;
        for (let i = 0; i < 2; i++) {
          const c = drawOne(room);
          if (c) challenger.hand.push(c);
        }
        anim = { eventId: nextEventId(), type: 'draw', targetId: challenger.id, count: cnt };
        room.lastLog = `CHALLENGE LOST! ${challenger.name} drew until ${ch.chosenColor.toUpperCase()} + 2 penalty cards (${cnt} total)!`;
      }
    } else if (ch.type === 'wild+2') {
      if (accept) {
        for (let i = 0; i < 2; i++) {
          const c = drawOne(room);
          if (c) challenger.hand.push(c);
        }
        anim = { eventId: nextEventId(), type: 'draw', targetId: challenger.id, count: 2 };
        room.lastLog = `${challenger.name} accepted +2.`;
      } else if (ch.attackerHadPrevColor) {
        for (let i = 0; i < 2; i++) {
          const c = drawOne(room);
          if (c) attacker.hand.push(c);
        }
        anim = { eventId: nextEventId(), type: 'draw', targetId: attacker.id, count: 2 };
        room.lastLog = `CHALLENGE WON! ${attacker.name} had a matching color and draws 2!`;
      } else {
        for (let i = 0; i < 4; i++) {
          const c = drawOne(room);
          if (c) challenger.hand.push(c);
        }
        anim = { eventId: nextEventId(), type: 'draw', targetId: challenger.id, count: 4 };
        room.lastLog = `CHALLENGE LOST! ${challenger.name} draws 4!`;
      }
    } else {
      // Standard Basic Wild +4
      if (accept) {
        const cnt = room.pendingStack;
        for (let i = 0; i < cnt; i++) {
          const c = drawOne(room);
          if (c) challenger.hand.push(c);
        }
        anim = { eventId: nextEventId(), type: 'draw', targetId: challenger.id, count: cnt };
        room.lastLog = `${challenger.name} accepted +${cnt}.`;
      } else if (ch.attackerHadPrevColor) {
        for (let i = 0; i < 4; i++) {
          const c = drawOne(room);
          if (c) attacker.hand.push(c);
        }
        anim = { eventId: nextEventId(), type: 'draw', targetId: attacker.id, count: 4 };
        room.lastLog = `CHALLENGE WON! ${attacker.name} had a matching color and draws 4!`;
      } else {
        for (let i = 0; i < 6; i++) {
          const c = drawOne(room);
          if (c) challenger.hand.push(c);
        }
        anim = { eventId: nextEventId(), type: 'draw', targetId: challenger.id, count: 6 };
        room.lastLog = `CHALLENGE LOST! ${challenger.name} draws 6!`;
      }
    }

    room.pendingStack = 0;
    room.pendingPenaltyType = 0;
    if (!checkEndConditions(room)) {
      if (accept || !ch.attackerHadPrevColor) room.turnIndex = nextActiveIndex(room, room.turnIndex, 1);
      resetTurnTimer(room);
      return broadcastState(room, anim);
    }
    broadcastState(room, { eventId: nextEventId(), type: 'win', winnerId: challenger.id, voice: 'win.mp3' });
  });

  socket.on('playCard', ({ code, cardIndex, chosenColor, swapTargetId }) => {
    const room = rooms.get(code);
    if (!room || !room.started || room.pendingRoulette) return;
    const player = room.players[room.turnIndex];
    if (!player || player.id !== socket.id) return;
    playCardInternal(room, player, cardIndex, chosenColor, swapTargetId, false);
  });

  socket.on('drawCard', ({ code }) => {
    const room = rooms.get(code);
    if (!room || !room.started || room.pendingRoulette) return;
    const player = room.players[room.turnIndex];
    if (!player || player.id !== socket.id) return;

    if (room.pendingStack > 0) {
      const cnt = room.pendingStack;
      room.pendingChallenge = null;
      for (let i = 0; i < cnt; i++) {
        const c = drawOne(room);
        if (c) player.hand.push(c);
      }
      player.calledUno = false;
      room.lastLog = `${player.name} absorbed +${cnt} cards!`;
      room.pendingStack = 0;
      room.pendingPenaltyType = 0;
      if (!checkEndConditions(room)) {
        room.turnIndex = nextActiveIndex(room, room.turnIndex, 1);
        resetTurnTimer(room);
        return broadcastState(room, { eventId: nextEventId(), type: 'draw', targetId: player.id, count: cnt });
      }
      return broadcastState(room, { eventId: nextEventId(), type: 'win', winnerId: player.id, voice: 'win.mp3' });
    }

    if (room.mode === 'nomercy') {
      let count = 0;
      while (true) {
        const c = drawOne(room);
        if (!c) break;
        player.hand.push(c);
        count++;
        if (player.hand.length >= 35 || canPlayCard(room, c)) break;
      }
      player.calledUno = false;
      room.lastLog = `${player.name} drew ${count} card(s).`;
      if (!checkEndConditions(room)) {
        resetTurnTimer(room);
        return broadcastState(room, { eventId: nextEventId(), type: 'draw', targetId: player.id, count });
      }
      return broadcastState(room, { eventId: nextEventId(), type: 'win', winnerId: player.id, voice: 'win.mp3' });
    }

    // UNO Basic & Flip: draw 1 card
    if (room.hasDrawnThisTurn) return;
    const c = drawOne(room);
    if (c) player.hand.push(c);
    player.calledUno = false;

    const nowCanPlay = player.hand.some(card => canPlayCard(room, card));
    if (!nowCanPlay) {
      room.lastLog = `${player.name} drew 1 card (unplayable) — turn skipped.`;
      room.turnIndex = nextActiveIndex(room, room.turnIndex, 1);
      resetTurnTimer(room);
      return broadcastState(room, { eventId: nextEventId(), type: 'draw', targetId: player.id, count: 1 });
    }

    room.lastLog = `${player.name} drew 1 card — play a card or pass.`;
    resetTurnTimer(room);
    room.hasDrawnThisTurn = true;
    return broadcastState(room, { eventId: nextEventId(), type: 'draw', targetId: player.id, count: 1 });
  });

  socket.on('passTurn', ({ code }) => {
    const room = rooms.get(code);
    if (!room || !room.started || room.pendingRoulette || room.pendingStack > 0) return;
    const player = room.players[room.turnIndex];
    if (!player || player.id !== socket.id || !room.hasDrawnThisTurn) return;
    room.lastLog = `${player.name} passed.`;
    room.turnIndex = nextActiveIndex(room, room.turnIndex, 1);
    resetTurnTimer(room);
    broadcastState(room);
  });

  socket.on('disconnect', () => {
    for (const [code, room] of rooms.entries()) {
      const idx = room.players.findIndex(p => p.id === socket.id);
      if (idx === -1) continue;
      const p = room.players[idx];
      p.offline = true;
      room.lastLog = `${p.name} disconnected (90s to rejoin before removal).`;
      broadcastState(room);

      p.disconnectTimer = setTimeout(() => {
        const r = rooms.get(code);
        if (!r) return;
        const removeIdx = r.players.findIndex(x => x.id === p.id && x.offline);
        if (removeIdx === -1) return;
        r.players.splice(removeIdx, 1);
        if (r.players.length === 0) {
          clearTimers(r);
          rooms.delete(code);
        } else {
          if (r.hostId === p.id) r.hostId = r.players[0].id;
          if (r.turnIndex >= r.players.length) r.turnIndex = 0;
          r.lastLog = `${p.name} was removed after 90s offline.`;
          broadcastState(r);
        }
      }, 90000);
      break;
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`UNO Multiplayer running on http://localhost:${PORT}`));
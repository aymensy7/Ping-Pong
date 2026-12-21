import {request, refreshCsrf} from './auth.js';
import {Network} from './network.js';
import {SnapshotBuffer, Prediction} from './interpolation.js';
import {bindInput} from './input.js';
import {Renderer} from './renderer.js';
import {bindFriends} from './friends.js';
import {C} from '../shared/constants.js';

const $ = id => document.getElementById(id);
const buffer = new SnapshotBuffer();
const prediction = new Prediction();
const renderer = new Renderer($('court'));
let user = null, register = false, phase = 'loading', side = null;
let opponent = '', retryTimer = null, retryCount = 0, authBusy = false, epoch = 0;

const music = $('backgroundMusic');
const musicVolume = $('musicVolume');
const muteEffects = $('muteEffects');
let audioContext, musicGain, effectsGain;
let effectsMuted = false;

function unlockAudio() {
  if (!screenActive()) return;
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;

  try {
    if (!audioContext) {
      audioContext = new AudioContext();
      musicGain = audioContext.createGain();
      musicGain.gain.value = musicVolume.valueAsNumber / 100;
      audioContext.createMediaElementSource(music).connect(musicGain);
      musicGain.connect(audioContext.destination);

      effectsGain = audioContext.createGain();
      effectsGain.gain.value = effectsMuted ? 0 : 1;
      effectsGain.connect(audioContext.destination);
    }
    if (audioContext.state !== 'running') audioContext.resume().catch(() => {});
    if (music.paused && musicVolume.valueAsNumber > 0) music.play().catch(() => {});
  } catch {
    // The game can still run if the browser cannot initialize audio.
  }
}

function playTone({frequency, endFrequency = frequency, duration, delay = 0, type = 'sine'}) {
  if (effectsMuted || !effectsGain || audioContext.state !== 'running') return;

  const start = audioContext.currentTime + delay;
  const end = start + duration;
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  oscillator.frequency.exponentialRampToValueAtTime(endFrequency, end);
  gain.gain.setValueAtTime(0.001, start);
  gain.gain.linearRampToValueAtTime(0.12, start + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.001, end);
  oscillator.connect(gain);
  gain.connect(effectsGain);
  oscillator.onended = () => gain.disconnect();
  oscillator.start(start);
  oscillator.stop(end);
}

// Browsers require a user gesture before sound can play.
document.addEventListener('click', unlockAudio);
document.addEventListener('keydown', unlockAudio);

musicVolume.addEventListener('input', () => {
  const volume = musicVolume.valueAsNumber;
  $('musicVolumeValue').textContent = `${volume}%`;
  musicGain?.gain.setTargetAtTime(volume / 100, audioContext.currentTime, 0.02);
  if (volume === 0) music.pause();
  else unlockAudio();
});

// Keep the slider's arrow keys from moving the paddle during a match.
musicVolume.addEventListener('keydown', event => {
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.stopPropagation();
});

muteEffects.addEventListener('click', () => {
  effectsMuted = !effectsMuted;
  muteEffects.textContent = effectsMuted ? 'Unmute effects' : 'Mute effects';
  muteEffects.dataset.muted = String(effectsMuted);
  effectsGain?.gain.setValueAtTime(effectsMuted ? 0 : 1, audioContext.currentTime);
});

const text = (id, value) => { $(id).textContent = value; };
const show = (id, visible = true) => { $(id).hidden = !visible; };

function screen(name) {
  document.body.dataset.screen = name;
  for (const id of ['authScreen', 'appScreen', 'loadingScreen']) {
    show(id, id === name);
  }
  if (name !== 'appScreen') music.pause();
  show('logout', !!user);
  text('identity', user?.username || '');
}

function overlay(title, detail = '') {
  $('courtOverlay').dataset.mode = /^\d+$/.test(title) ? 'countdown' : 'message';
  text('overlayTitle', title);
  text('overlayDetail', detail);
  show('overlayDetail', detail !== '');
  show('courtOverlay');
}

function showRoomCode(code = '') {
  text('roomCode', code);
  show('roomCodeDisplay', !!code);
  show('createRoom', !code);
  show('joinRoom', !code);
}

function lobby() {
  phase = 'lobby';
  side = null;
  buffer.clear();
  prediction.reset();
  resetKeys();
  screen('appScreen');
  text('headline', 'Lobby');
  text('leftName', user?.username || '');
  text('rightName', '—');
  text('leftScore', '0');
  text('rightScore', '0');
  text('roomLabel', '');
  text('notice', '');
  show('play');
  show('friendsPanel');
  show('roomPanel');
  showRoomCode();
  $('play').disabled = net.ws?.readyState !== 1;
  show('leave', false);
  show('rematch', false);
  show('courtOverlay', false);
}

function loginView() {
  user = null;
  phase = 'login';
  clearTimeout(retryTimer);
  net.stop();
  screen('authScreen');
  text('connection', '● SIGNED OUT');
  renderAuth();
}

function renderAuth() {
  text('authTitle', register ? 'Create an account' : 'Log in');
  text('submitAuth', register ? 'Create account' : 'Log in');
  text('switchAuth', register ? 'Log in' : 'Create an account');
  show('confirmation', register);
  $('confirmPassword').required = register;
  $('password').autocomplete = register ? 'new-password' : 'current-password';
  text('authError', '');
}

function handle(m) {
  switch (m.t) {
    case 'welcome':
      retryCount = 0;
      friends.reset();
      text('connection', '● CONNECTED');
      $('play').disabled = false;
      text('targetScore', String(m.config.winScore).padStart(2, '0'));
      break;

    case 'queued':
      phase = 'queued';
      show('play', false);
      show('leave');
      overlay('Finding an opponent…');
      break;

    case 'matched':
      side = m.side;
      opponent = m.opponentName;
      phase = 'countdown';
      prediction.reset();
      buffer.clear();
      screen('appScreen');
      show('play', false);
      show('friendsPanel', false);
      show('roomPanel', false);
      show('rematch', false);
      show('leave');
      text('headline', 'Match');
      text('roomLabel', 'Room ' + m.roomId.slice(0, 8).toUpperCase());
      text('leftName', user.username);
      text('rightName', opponent);
      text('notice', '');
      overlay('Get ready');
      break;

    case 'room_waiting':
      phase = 'room_waiting';
      $('roomPanel').open = true;
      showRoomCode(m.code);
      show('play', false);
      show('friendsPanel', false);
      show('leave');
      text('notice', '');
      overlay('Waiting for a player…');
      break;

    case 'state': {
      const previous = phase;
      phase = m.status;
      buffer.push(m);
      if (side) prediction.reconcile(m, side, net.rtt);
      text('leftScore', m.score[side || 'left']);
      text('rightScore', m.score[side === 'left' ? 'right' : 'left']);

      if (phase === 'playing') {
        show('courtOverlay', false);
        if (previous !== 'playing') {
          resetKeys();
          prediction.dir = 0;
        }
      } else if (phase === 'countdown') {
        overlay(String(Math.max(1, Math.ceil(m.remaining))));
      } else if (phase === 'paused') {
        overlay('Match paused', 'Waiting for your opponent to reconnect.');
      }
      break;
    }

    case 'countdown':
      show('rematch', false);
      $('rematch').disabled = false;
      resetKeys();
      text('notice', '');
      overlay(String(m.seconds));
      break;

    case 'paddle_hit':
      // The renderer shows the ball using the snapshot interpolation delay.
      playTone({
        frequency: 620,
        endFrequency: 270,
        duration: 0.065,
        type: 'triangle',
        delay: C.interpolationMs / 1000,
      });
      break;

    case 'friend_list':
    case 'friend_presence':
    case 'friend_invite_received':
    case 'friend_invite_closed':
    case 'friend_feedback':
      friends.handle(m);
      break;

    case 'point':
      text('notice', m.scorer === side ? 'You scored.' : opponent + ' scored.');
      playTone({frequency: 523.25, duration: 0.12});
      playTone({frequency: 783.99, duration: 0.18, delay: 0.08});
      break;

    case 'gameover': {
      phase = 'finished';
      resetKeys();
      text('notice', '');
      const detail = {reconnect_timeout: 'Reconnect timed out.', leave: 'A player left.'};
      overlay(m.winner === side ? 'You win' : 'You lose',
        m.reason === 'score' ? '' : detail[m.reason] || 'Match ended early.');
      show('rematch', m.rematchPossible !== false);
      $('rematch').disabled = false;
      show('leave');
      break;
    }

    case 'rematch_vote':
      text('notice', 'Rematch ready: ' + m.count + '/2');
      break;

    case 'opponent_left':
      if (m.reason !== 'reconnecting') {
        show('rematch', false);
        text('notice', 'Opponent left.');
      }
      break;

    case 'resumed':
      text('notice', 'Match resumed.');
      resetKeys();
      break;

    case 'lobby':
      lobby();
      break;

    case 'pong':
      text('latency', Math.round(net.rtt) + ' ms');
      break;

    case 'error':
      text('notice', m.message);
      if (m.code === 'OPPONENT_GONE') {
        show('rematch', false);
        $('rematch').disabled = false;
      }
      break;

    case 'shutdown':
      text('notice', m.message);
      break;
  }
}

const net = new Network(handle, event => {
  resetKeys();
  text('connection', '● RECONNECTING');
  $('play').disabled = true;
  if (event.code === 4001) {
    loginView();
    text('authError', 'Session expired. Log in again.');
    return;
  }
  if (phase === 'playing' || phase === 'countdown') {
    phase = 'paused';
    overlay('Reconnecting…');
  }
  scheduleReconnect();
});
const friends = bindFriends((type, data) => net.send(type, data));

function scheduleReconnect() {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(async () => {
    try {
      await request('me');
      await net.connect();
      if (!side) lobby();
    } catch (e) {
      if (e.status === 401) {
        loginView();
        return;
      }
      text('notice', 'Connection lost. Retrying…');
      scheduleReconnect();
    }
  }, Math.min(4000, 400 * 2 ** Math.min(retryCount++, 4)));
}

const resetKeys = bindInput({
  enabled: () => phase === 'playing' && screenActive() && !$('guideDialog').open,
  change: dir => {
    const worldDir = side === 'right' ? -dir : dir;
    if (phase === 'playing') net.send('input', prediction.input(worldDir));
    else prediction.dir = 0;
  },
});

function screenActive() {
  return !$('appScreen').hidden;
}

$('switchAuth').onclick = () => {
  register = !register;
  renderAuth();
};

$('authForm').onsubmit = async e => {
  e.preventDefault();
  if (authBusy) return;
  authBusy = true;
  $('submitAuth').disabled = true;
  text('authError', '');

  try {
    const password = $('password').value;
    if (register && password !== $('confirmPassword').value) {
      throw Error('Passwords do not match.');
    }
    await refreshCsrf();
    const result = await request(register ? 'register' : 'login', {
      username: $('username').value,
      password,
    });
    user = result.user;
    $('authForm').reset();
    await connectLobby();
  } catch (e) {
    text('authError', e.message);
    if (user) {
      screen('appScreen');
      text('notice', e.message);
      scheduleReconnect();
    }
  } finally {
    authBusy = false;
    $('submitAuth').disabled = false;
  }
};

$('logout').onclick = async () => {
  try {
    await refreshCsrf();
    await request('logout', {});
    epoch++;
    loginView();
  } catch (e) {
    text('notice', e.message);
  }
};

$('play').onclick = () => { net.send('join'); };
$('leave').onclick = () => { resetKeys(); net.send('leave'); };
$('rematch').onclick = () => { net.send('rematch'); $('rematch').disabled = true; };
$('createRoom').onclick = () => { net.send('room_create'); };
$('joinRoom').onsubmit = event => {
  event.preventDefault();
  net.send('room_join', {code: $('roomCodeInput').value});
};

async function connectLobby() {
  lobby();
  await net.connect();
  $('play').disabled = false;
}

async function boot() {
  const current = ++epoch;
  screen('loadingScreen');
  text('loadingMessage', 'Connecting…');
  show('retry', false);

  try {
    const result = await request('me');
    if (current !== epoch) return;
    user = result.user;
    await refreshCsrf();
    await connectLobby();
  } catch (e) {
    if (e.status === 401) {
      await refreshCsrf();
      loginView();
    } else {
      text('loadingMessage', 'Could not connect.');
      screen('loadingScreen');
      show('retry');
    }
  }
}

$('retry').onclick = boot;

const guide = $('guideDialog');
for (const trigger of document.querySelectorAll('.guide-trigger')) {
  trigger.onclick = () => {
    resetKeys();
    guide.showModal();
  };
}

$('closeGuide').onclick = $('gotIt').onclick = () => guide.close();
guide.addEventListener('click', event => {
  if (event.target === guide) {
    const r = guide.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) {
      guide.close();
    }
  }
});

$('passwordToggle').onclick = () => {
  const visible = $('password').type === 'password';
  $('password').type = visible ? 'text' : 'password';
  text('passwordToggle', visible ? 'Hide' : 'Show');
  $('passwordToggle').setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
  $('passwordToggle').setAttribute('aria-pressed', String(visible));
};

$('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await $('arena').requestFullscreen();
  } catch {
    text('notice', 'Fullscreen unavailable.');
  }
};

document.addEventListener('fullscreenchange', () => {
  $('fullscreen').setAttribute(
    'aria-label', document.fullscreenElement ? 'Exit arena fullscreen' : 'Open arena fullscreen',
  );
});

let previous = performance.now();

function frame(now) {
  const dt = Math.min((now - previous) / 1000, 0.05);
  previous = now;
  prediction.frame(dt, phase === 'playing');
  if (screenActive()) renderer.draw(buffer.sample(now), side, prediction.y);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
boot();

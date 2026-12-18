import { request, refreshCsrf } from "./auth.js";
import { Network } from "./network.js";
import { SnapshotBuffer, Prediction } from "./interpolation.js";
import { bindInput } from "./input.js";
import { Renderer } from "./renderer.js";
import { C } from "../shared/constants.js";

const $ = (id) => document.getElementById(id);
const buffer = new SnapshotBuffer();
const prediction = new Prediction();
const renderer = new Renderer($("court"));
let user = null,
  register = false,
  phase = "loading",
  side = null;
let lastState = null,
  opponent = "",
  retryTimer = null,
  retryCount = 0;
let authBusy = false,
  epoch = 0;

const music = $("backgroundMusic");
const musicVolume = $("musicVolume");
const muteEffects = $("muteEffects");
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
    if (audioContext.state !== "running") audioContext.resume().catch(() => {});
    if (music.paused && musicVolume.valueAsNumber > 0)
      music.play().catch(() => {});
  } catch {
    // The game can still run if the browser cannot initialize audio.
  }
}

function playTone({
  frequency,
  endFrequency = frequency,
  duration,
  delay = 0,
  type = "sine",
}) {
  if (effectsMuted || !effectsGain || audioContext.state !== "running") return;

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
document.addEventListener("click", unlockAudio);
document.addEventListener("keydown", unlockAudio);

musicVolume.addEventListener("input", () => {
  const volume = musicVolume.valueAsNumber;
  $("musicVolumeValue").textContent = `${volume}%`;
  musicGain?.gain.setTargetAtTime(volume / 100, audioContext.currentTime, 0.02);
  if (volume === 0) music.pause();
  else unlockAudio();
});

// Keep the slider's arrow keys from moving the paddle during a match.
musicVolume.addEventListener("keydown", (event) => {
  if (event.key === "ArrowLeft" || event.key === "ArrowRight")
    event.stopPropagation();
});

muteEffects.addEventListener("click", () => {
  effectsMuted = !effectsMuted;
  muteEffects.textContent = effectsMuted ? "Unmute effects" : "Mute effects";
  muteEffects.dataset.muted = String(effectsMuted);
  effectsGain?.gain.setValueAtTime(
    effectsMuted ? 0 : 1,
    audioContext.currentTime,
  );
});

const text = (id, value) => {
  $(id).textContent = value;
};
const show = (id, yes = true) => {
  $(id).hidden = !yes;
};

function buttonLabel(id, label) {
  const arrow = document.createElement("span");
  arrow.textContent = "↗";
  arrow.setAttribute("aria-hidden", "true");
  $(id).replaceChildren(document.createTextNode(label), arrow);
}

function screen(name) {
  document.body.dataset.screen = name;
  for (const id of ["authScreen", "appScreen", "loadingScreen"]) {
    show(id, id === name);
  }
  if (name !== "appScreen") music.pause();
  show("logout", !!user);
  text("identity", user?.username || "");
}

function overlay(label, title, detail) {
  $("courtOverlay").dataset.mode = /^\d+$/.test(title)
    ? "countdown"
    : "message";
  show("courtOverlay");
  text("overlayLabel", label);
  text("overlayTitle", title);
  text("overlayDetail", detail);
}

function lobby() {
  phase = "lobby";
  side = null;
  lastState = null;
  buffer.clear();
  prediction.reset();
  resetKeys();
  screen("appScreen");
  text("headline", "Your next rival awaits.");
  text(
    "description",
    `Join the queue. Meet your match. First to ${net.config?.winScore || 7} takes the game.`,
  );
  text("leftName", user?.username || "Your paddle");
  text("rightName", "Waiting for rival");
  text("leftYou", "");
  text("rightYou", "");
  text("leftScore", "0");
  text("rightScore", "0");
  text("actionTitle", "Step into\nthe arena.");
  text(
    "actionDetail",
    "Find a rival. Make your move. Let the best reflexes win.",
  );
  text("roomLabel", "PORTRAIT COURT / 450 × 800");
  show("play");
  $("play").disabled = net.ws?.readyState !== 1;
  show("leave", false);
  show("rematch", false);
  overlay(
    "THE COURT IS CALLING",
    "Let’s make it a match.",
    "Find an opponent and put your reflexes to the test.",
  );
}

function loginView() {
  user = null;
  phase = "login";
  clearTimeout(retryTimer);
  net.stop();
  screen("authScreen");
  text("connection", "● SIGNED OUT");
  renderAuth();
}

function renderAuth() {
  text(
    "authTitle",
    register ? "Make it\nyour game." : "Back for\nanother round?",
  );
  text(
    "authSubtitle",
    register
      ? "Create your account. Your first rivalry starts right here."
      : "Log in, find your rival, and let your reflexes do the talking.",
  );
  buttonLabel(
    "submitAuth",
    register ? "Create your account" : "Enter the arena",
  );
  text("switchText", register ? "Already a player?" : "Your first time here?");
  text("switchAuth", register ? "Log in" : "Create an account");
  show("confirmation", register);
  $("confirmPassword").required = register;
  $("password").autocomplete = register ? "new-password" : "current-password";
  text("authError", "");
}

function handle(m) {
  switch (m.t) {
    case "welcome":
      net.config = m.config;
      retryCount = 0;
      text("connection", "● CONNECTED");
      $("play").disabled = false;
      text("targetScore", String(m.config.winScore).padStart(2, "0"));
      break;

    case "queued":
      phase = "queued";
      show("play", false);
      show("leave");
      text("actionTitle", "Finding your rival…");
      text(
        "actionDetail",
        "Keep this window open. The next player in the queue will join you.",
      );
      overlay(
        "MATCHMAKING",
        "Waiting for player two.",
        "Invite a friend to open the game and find a match.",
      );
      break;

    case "matched":
      side = m.side;
      opponent = m.opponentName;
      phase = "countdown";
      prediction.reset();
      buffer.clear();
      screen("appScreen");
      show("play", false);
      show("rematch", false);
      show("leave");
      text("headline", "Every point counts.");
      text("actionTitle", "Your paddle is at the bottom.");
      text(
        "actionDetail",
        "Move left or right with A / D or ← / →. Edge hits create sharper returns.",
      );
      text("roomLabel", "ROOM / " + m.roomId.slice(0, 8).toUpperCase());
      text("leftName", user.username);
      text("rightName", opponent);
      text("leftYou", "YOU");
      text("rightYou", "");
      text("notice", "");
      break;

    case "state": {
      const previous = phase;
      lastState = m;
      phase = m.status;
      buffer.push(m);
      if (side) prediction.reconcile(m, side, net.rtt);
      text("leftScore", m.score[side || "left"]);
      text("rightScore", m.score[side === "left" ? "right" : "left"]);

      if (phase === "playing") {
        show("courtOverlay", false);
        if (previous !== "playing") {
          resetKeys();
          prediction.dir = 0;
        }
      } else if (phase === "countdown") {
        overlay(
          "NEXT SERVE",
          String(Math.max(1, Math.ceil(m.remaining))),
          "Get your paddle ready.",
        );
      } else if (phase === "paused") {
        overlay(
          "MATCH PAUSED",
          "Connection interrupted.",
          "Waiting up to 10 seconds for the missing player to return.",
        );
      }
      break;
    }

    case "countdown":
      show("rematch", false);
      $("rematch").disabled = false;
      resetKeys();
      text("notice", "");
      break;

    case "paddle_hit":
      // The renderer shows the ball using the snapshot interpolation delay.
      playTone({
        frequency: 620,
        endFrequency: 270,
        duration: 0.065,
        type: "triangle",
        delay: C.interpolationMs / 1000,
      });
      break;

    case "point":
      text(
        "notice",
        `${m.scorer === side ? "You" : opponent} scored. Next serve incoming.`,
      );
      playTone({ frequency: 523.25, duration: 0.12 });
      playTone({ frequency: 783.99, duration: 0.18, delay: 0.08 });
      break;

    case "gameover":
      phase = "finished";
      resetKeys();
      overlay(
        "MATCH COMPLETE",
        m.winner === side ? "You take the game." : "A worthy opponent.",
        m.reason === "score"
          ? `${m.score[side || "left"]} : ${m.score[side === "left" ? "right" : "left"]} · You : rival`
          : `Match ended: ${m.reason.replaceAll("_", " ")}.`,
      );
      text(
        "actionTitle",
        m.winner === side ? "Nicely played." : "One more rally?",
      );
      text(
        "actionDetail",
        "Both players must request a rematch to start again.",
      );
      show("rematch", m.rematchPossible !== false);
      $("rematch").disabled = false;
      show("leave");
      break;

    case "rematch_vote":
      text("notice", `${m.count}/2 players ready for a rematch.`);
      break;

    case "opponent_left":
      if (m.reason !== "reconnecting") {
        show("rematch", false);
        text(
          "notice",
          "Opponent left. Return to the lobby to find another match.",
        );
      }
      break;

    case "resumed":
      text("notice", "Both players reconnected. Match resumed.");
      resetKeys();
      break;

    case "lobby":
      lobby();
      break;

    case "pong":
      text("latency", `${Math.round(net.rtt)} ms / RTT`);
      break;

    case "error":
      text("notice", m.message);
      if (m.code === "OPPONENT_GONE") {
        show("rematch", false);
        $("rematch").disabled = false;
      }
      break;

    case "shutdown":
      text("notice", m.message);
      break;
  }
}

const net = new Network(handle, async (event) => {
  resetKeys();
  text("connection", "● RECONNECTING");
  $("play").disabled = true;
  if (event.code === 4001) {
    loginView();
    text("authError", "Your session ended. Please log in again.");
    return;
  }
  if (phase === "playing" || phase === "countdown") {
    phase = "paused";
    overlay(
      "RECONNECTING",
      "Hold your position.",
      "Trying to resume your match…",
    );
  }
  scheduleReconnect();
});

function scheduleReconnect() {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(
    async () => {
      try {
        await request("me");
        await net.connect();
        if (!side) lobby();
      } catch (e) {
        if (e.status === 401) {
          loginView();
          return;
        }
        text(
          "notice",
          "Connection unavailable. Retrying automatically. If another tab is playing, close it first.",
        );
        scheduleReconnect();
      }
    },
    Math.min(4000, 400 * 2 ** Math.min(retryCount++, 4)),
  );
}

const resetKeys = bindInput({
  enabled: () =>
    phase === "playing" && screenActive() && !$("guideDialog").open,
  change: (dir) => {
    const worldDir = side === "right" ? -dir : dir;
    if (phase === "playing") net.send("input", prediction.input(worldDir));
    else prediction.dir = 0;
  },
});

function screenActive() {
  return !$("appScreen").hidden;
}

$("switchAuth").onclick = () => {
  register = !register;
  renderAuth();
};

$("authForm").onsubmit = async (e) => {
  e.preventDefault();
  if (authBusy) return;
  authBusy = true;
  $("submitAuth").disabled = true;
  text("authError", "");

  try {
    const password = $("password").value;
    if (register && password !== $("confirmPassword").value) {
      throw Error("Passwords do not match.");
    }
    await refreshCsrf();
    const result = await request(register ? "register" : "login", {
      username: $("username").value,
      password,
    });
    user = result.user;
    $("authForm").reset();
    await connectLobby();
  } catch (e) {
    text("authError", e.message);
    if (user) {
      screen("appScreen");
      text("notice", e.message);
      scheduleReconnect();
    }
  } finally {
    authBusy = false;
    $("submitAuth").disabled = false;
  }
};

$("logout").onclick = async () => {
  try {
    await refreshCsrf();
    await request("logout", {});
    epoch++;
    loginView();
  } catch (e) {
    text("notice", e.message);
  }
};

$("play").onclick = () => {
  net.send("join");
};
$("leave").onclick = () => {
  resetKeys();
  net.send("leave");
};
$("rematch").onclick = () => {
  net.send("rematch");
  $("rematch").disabled = true;
};

async function connectLobby() {
  screen("appScreen");
  lobby();
  await net.connect();
  $("play").disabled = false;
}

async function boot() {
  const current = ++epoch;
  screen("loadingScreen");
  show("retry", false);

  try {
    const result = await request("me");
    if (current !== epoch) return;
    user = result.user;
    await refreshCsrf();
    await connectLobby();
  } catch (e) {
    if (e.status === 401) {
      await refreshCsrf();
      loginView();
    } else {
      text(
        "loadingMessage",
        "The server could not be reached. Check your connection and try again.",
      );
      screen("loadingScreen");
      show("retry");
    }
  }
}

$("retry").onclick = boot;

// Arena presentation controls are independent of networking and match rules.
const guide = $("guideDialog");
for (const trigger of document.querySelectorAll(".guide-trigger")) {
  trigger.onclick = () => {
    resetKeys();
    guide.showModal();
  };
}

$("closeGuide").onclick = $("gotIt").onclick = () => guide.close();
guide.addEventListener("click", (event) => {
  if (event.target === guide) {
    const r = guide.getBoundingClientRect();
    if (
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom
    ) {
      guide.close();
    }
  }
});

$("passwordToggle").onclick = () => {
  const visible = $("password").type === "password";
  $("password").type = visible ? "text" : "password";
  text("passwordToggle", visible ? "Hide" : "Show");
  $("passwordToggle").setAttribute(
    "aria-label",
    visible ? "Hide password" : "Show password",
  );
  $("passwordToggle").setAttribute("aria-pressed", String(visible));
};

$("fullscreen").onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await $("arena").requestFullscreen();
  } catch {
    text(
      "notice",
      "Fullscreen is not available in this browser. You can still play in the current view.",
    );
  }
};

document.addEventListener("fullscreenchange", () => {
  $("fullscreen").setAttribute(
    "aria-label",
    document.fullscreenElement
      ? "Exit arena fullscreen"
      : "Open arena fullscreen",
  );
});

let previous = performance.now();

function frame(now) {
  const dt = Math.min((now - previous) / 1000, 0.05);
  previous = now;
  prediction.frame(dt, phase === "playing");
  if (screenActive()) renderer.draw(buffer.sample(now), side, prediction.y);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
boot();

const WORLD_RECORD = 2.76;
const LEGACY_STORAGE_KEY = "rubikTimerSolves";
const STORAGE_KEY = "speedcubeTimerProfiles";
const ACCOUNTS_KEY = "cubeTimerLocalAccounts";
const ACTIVE_ACCOUNT_KEY = "cubeTimerActiveAccount";
const averageTargets = [5, 15, 50, 100, 200, 500, 1000];
const firebaseReady = Boolean(window.cubeTimerFirebaseReady && window.firebase);
const firebaseApp = firebaseReady ? firebase.initializeApp(window.cubeTimerFirebaseConfig) : null;
const auth = firebaseReady ? firebase.auth() : null;
const db = firebaseReady ? firebase.firestore() : null;

const authGate = document.getElementById("authGate");
const authNote = document.getElementById("authNote");
const authUsername = document.getElementById("authUsername");
const authPassword = document.getElementById("authPassword");
const accountDone = document.getElementById("accountDone");
const signOutButton = document.getElementById("signOutButton");
const timerDisplay = document.getElementById("timerDisplay");
const timerFace = document.getElementById("timerFace");
const timerHint = document.getElementById("timerHint");
const startButton = document.getElementById("startButton");
const bestTime = document.getElementById("bestTime");
const miniBest = document.getElementById("miniBest");
const miniWorst = document.getElementById("miniWorst");
const miniMean = document.getElementById("miniMean");
const solveCount = document.getElementById("solveCount");
const sessionSolves = document.getElementById("sessionSolves");
const sessionMean = document.getElementById("sessionMean");
const sessionAo5 = document.getElementById("sessionAo5");
const sessionAo15 = document.getElementById("sessionAo15");
const sessionProfile = document.getElementById("sessionProfile");
const quickAo5 = document.getElementById("quickAo5");
const quickAo15 = document.getElementById("quickAo15");
const quickAo50 = document.getElementById("quickAo50");
const quickAo100 = document.getElementById("quickAo100");
const statsGrid = document.getElementById("statsGrid");
const timesList = document.getElementById("timesList");
const distributionBars = document.getElementById("distributionBars");
const leaderboardList = document.getElementById("leaderboardList");
const messageLine = document.getElementById("messageLine");
const clearAll = document.getElementById("clearAll");
const profileSelect = document.getElementById("profileSelect");
const profileName = document.getElementById("profileName");
const addProfile = document.getElementById("addProfile");
const deleteProfile = document.getElementById("deleteProfile");
const activeProfileLabel = document.getElementById("activeProfileLabel");
const mobileProfileName = document.getElementById("mobileProfileName");
const mobileNewScramble = document.getElementById("mobileNewScramble");
const mobileJumpTimes = document.getElementById("mobileJumpTimes");
const historySection = document.getElementById("historySection");
const deleteDialog = document.getElementById("deleteDialog");
const deleteTimeText = document.getElementById("deleteTimeText");
const championBurst = document.getElementById("championBurst");
const recordBurst = document.getElementById("recordBurst");
const scrambleText = document.getElementById("scrambleText");
const newScramble = document.getElementById("newScramble");
const backgroundPuzzles = [...document.querySelectorAll(".puzzle-bg")];

let currentAccountName = localStorage.getItem(ACTIVE_ACCOUNT_KEY) || "";
let state = loadState();
let running = false;
let inspecting = false;
let startTime = 0;
let tickId = 0;
let inspectionId = 0;
let inspectionStartedAt = 0;
let inspectionBeeped = false;
let lastSpaceTap = 0;
let pendingDeleteId = null;
let currentCloudUser = null;
let leaderboardStop = null;

function uid() {
  return globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
}

function loadState() {
  const account = getCurrentAccount();
  if (account?.state) return account.state;

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved?.profiles?.length) return saved;
  } catch {
    // Use default state below.
  }

  let legacySolves = [];
  try {
    legacySolves = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY)) || [];
  } catch {
    legacySolves = [];
  }

  const profile = { id: uid(), name: "SpeedyCuber", solves: legacySolves };
  return { activeProfileId: profile.id, profiles: [profile] };
}

function saveState() {
  const accounts = loadAccounts();
  if (currentAccountName && accounts[currentAccountName]) {
    accounts[currentAccountName].state = state;
    accounts[currentAccountName].updatedAt = new Date().toISOString();
    saveAccounts(accounts);
  } else {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }
  saveCloudState();
  if (!firebaseReady) renderLeaderboard();
}

function activeProfile() {
  return state.profiles.find((profile) => profile.id === state.activeProfileId) || state.profiles[0];
}

function activeSolves() {
  return activeProfile().solves;
}

function loadAccounts() {
  try {
    return JSON.parse(localStorage.getItem(ACCOUNTS_KEY)) || {};
  } catch {
    return {};
  }
}

function saveAccounts(accounts) {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
}

function getCurrentAccount() {
  if (!currentAccountName) return null;
  return loadAccounts()[currentAccountName] || null;
}

async function hashPassword(password) {
  if (!globalThis.crypto?.subtle) {
    let hash = 0;
    const text = `cube-timer:${password}`;
    for (let index = 0; index < text.length; index += 1) {
      hash = ((hash << 5) - hash + text.charCodeAt(index)) | 0;
    }
    return `local-${Math.abs(hash)}`;
  }
  const bytes = new TextEncoder().encode(`cube-timer:${password}`);
  const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function defaultStateFor(name) {
  const profile = { id: uid(), name, solves: [] };
  return { activeProfileId: profile.id, profiles: [profile] };
}

function usernameToEmail(username) {
  return `${username.toLowerCase().replace(/[^a-z0-9._-]/g, "_")}@cubetimer.local`;
}

function userDoc() {
  if (!db || !currentCloudUser) return null;
  return db.collection("cubeTimerUsers").doc(currentCloudUser.uid);
}

function leaderboardDoc() {
  if (!db || !currentCloudUser) return null;
  return db.collection("cubeTimerLeaderboard").doc(currentCloudUser.uid);
}

async function loadCloudState(username) {
  const ref = userDoc();
  if (!ref) return false;
  const snapshot = await ref.get();
  if (snapshot.exists) {
    const data = snapshot.data();
    currentAccountName = data.username || username;
    state = data.state || defaultStateFor(currentAccountName);
    localStorage.setItem(ACTIVE_ACCOUNT_KEY, currentAccountName);
    return true;
  }
  currentAccountName = username;
  state = defaultStateFor(username);
  localStorage.setItem(ACTIVE_ACCOUNT_KEY, username);
  await saveCloudState();
  return true;
}

async function saveCloudState() {
  const profile = activeProfile();
  const solves = activeSolves();
  const best = getBest();
  const ref = userDoc();
  const leaderRef = leaderboardDoc();
  if (!ref || !leaderRef) return;

  await ref.set({
    username: currentAccountName,
    state,
    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
  }, { merge: true });

  if (Number.isFinite(best)) {
    await leaderRef.set({
      username: currentAccountName,
      profileName: profile.name,
      best,
      solves: solves.length,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
  }
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return "--";
  if (seconds >= 60) {
    const minutes = Math.floor(seconds / 60);
    const rest = seconds - minutes * 60;
    return `${minutes}:${rest.toFixed(2).padStart(5, "0")}`;
  }
  return seconds.toFixed(2);
}

function mean(items) {
  if (!items.length) return null;
  return items.reduce((sum, time) => sum + time, 0) / items.length;
}

function getBest(list = activeSolves()) {
  return list.length ? Math.min(...list.map((solve) => solve.time)) : null;
}

function getWorst(list = activeSolves()) {
  return list.length ? Math.max(...list.map((solve) => solve.time)) : null;
}

function wcaAverage(items) {
  if (items.length < 3) return null;
  const sorted = [...items].sort((a, b) => a - b);
  const trimmed = items.length >= 5 ? sorted.slice(1, -1) : sorted;
  return mean(trimmed);
}

function milestoneAverage(target) {
  const solves = activeSolves();
  if (solves.length < target) return null;
  return wcaAverage(solves.slice(0, target).map((solve) => solve.time));
}

function currentAverage(target) {
  const solves = activeSolves();
  if (solves.length < target) return null;
  return wcaAverage(solves.slice(-target).map((solve) => solve.time));
}

function renderProfiles(profile) {
  profileSelect.innerHTML = state.profiles.map((item) => `
    <option value="${item.id}" ${item.id === profile.id ? "selected" : ""}>${item.name}</option>
  `).join("");
}

function renderBars(times) {
  const buckets = [0, 0, 0, 0, 0, 0, 0, 0];
  times.forEach((time) => {
    const index = Math.min(7, Math.max(0, Math.floor((time - 6) / 2)));
    buckets[index] += 1;
  });
  const max = Math.max(1, ...buckets);
  distributionBars.innerHTML = buckets.map((count) => `<span style="height:${Math.max(5, (count / max) * 100)}%"></span>`).join("");
}

function renderLeaderboard() {
  if (firebaseReady) {
    leaderboardList.innerHTML = `<p class="eyebrow">Loading online leaderboard...</p>`;
    return;
  }

  const accounts = loadAccounts();
  const rows = Object.entries(accounts)
    .map(([username, account]) => {
      const solves = account.state?.profiles?.flatMap((profile) => profile.solves || []) || [];
      const best = solves.length ? Math.min(...solves.map((solve) => solve.time)) : null;
      return { displayName: username, best, solves: solves.length };
    })
    .filter((row) => Number.isFinite(row.best))
    .sort((a, b) => a.best - b.best)
    .slice(0, 25);

  if (!rows.length) {
    leaderboardList.innerHTML = `<p class="eyebrow">No leaderboard records yet.</p>`;
    return;
  }
  leaderboardList.innerHTML = rows.map((row, index) => `
    <article class="leader-row">
      <span>#${index + 1}</span>
      <strong>${row.displayName || "SpeedyCuber"}</strong>
      <em>${formatTime(row.best)}</em>
      <small>${row.solves || 0} solves</small>
    </article>
  `).join("");
}

function watchCloudLeaderboard() {
  if (!db) {
    renderLeaderboard();
    return;
  }
  if (leaderboardStop) leaderboardStop();
  leaderboardStop = db.collection("cubeTimerLeaderboard")
    .orderBy("best", "asc")
    .limit(25)
    .onSnapshot((snapshot) => {
      const rows = snapshot.docs.map((doc) => doc.data());
      if (!rows.length) {
        leaderboardList.innerHTML = `<p class="eyebrow">No leaderboard records yet.</p>`;
        return;
      }
      leaderboardList.innerHTML = rows.map((row, index) => `
        <article class="leader-row">
          <span>#${index + 1}</span>
          <strong>${row.username || "SpeedyCuber"}</strong>
          <em>${formatTime(row.best)}</em>
          <small>${row.solves || 0} solves</small>
        </article>
      `).join("");
    }, () => {
      leaderboardList.innerHTML = `<p class="eyebrow">Leaderboard needs Firestore rules and indexes enabled.</p>`;
    });
}

function render() {
  const profile = activeProfile();
  const solves = activeSolves();
  const times = solves.map((solve) => solve.time);
  const best = getBest();
  const worst = getWorst();
  const avg = mean(times);
  const latest = [...solves].reverse();

  bestTime.textContent = formatTime(best);
  miniBest.textContent = formatTime(best);
  miniWorst.textContent = formatTime(worst);
  miniMean.textContent = formatTime(avg);
  solveCount.textContent = solves.length;
  sessionSolves.textContent = solves.length;
  sessionMean.textContent = formatTime(avg);
  sessionAo5.textContent = formatTime(currentAverage(5));
  sessionAo15.textContent = formatTime(currentAverage(15));
  quickAo5.textContent = formatTime(currentAverage(5));
  quickAo15.textContent = formatTime(currentAverage(15));
  quickAo50.textContent = formatTime(currentAverage(50));
  quickAo100.textContent = formatTime(currentAverage(100));
  activeProfileLabel.textContent = `${profile.name} profile`;
  mobileProfileName.textContent = profile.name;
  sessionProfile.textContent = profile.name;

  renderProfiles(profile);
  renderBars(times);

  statsGrid.innerHTML = averageTargets.map((target) => `
    <article class="stat-card">
      <span>First ${target}</span>
      <strong>${formatTime(milestoneAverage(target))}</strong>
    </article>
    <article class="stat-card">
      <span>Current Ao${target}</span>
      <strong>${formatTime(currentAverage(target))}</strong>
    </article>
  `).join("");

  if (!solves.length) {
    timesList.innerHTML = `<p class="eyebrow">No solves yet</p>`;
    return;
  }

  timesList.innerHTML = latest.map((solve) => {
    const solveNumber = solves.findIndex((item) => item.id === solve.id) + 1;
    const previous = solves[solveNumber - 2]?.time;
    const delta = Number.isFinite(previous) ? solve.time - previous : 0;
    const deltaText = delta === 0 ? "--" : `${delta > 0 ? "+" : ""}${delta.toFixed(2)}`;
    return `
      <button class="time-chip ${solve.time === best ? "record" : ""}" type="button" data-id="${solve.id}">
        <small>${solveNumber}</small>
        <strong>${formatTime(solve.time)}</strong>
        <em style="color:${delta > 0 ? "var(--red)" : "var(--green)"}">${deltaText}</em>
        <span>⌫</span>
      </button>
    `;
  }).join("");
}

function startTimer() {
  if (authGate.classList.contains("active")) return;
  if (running || deleteDialog.open) return;
  stopInspection();
  running = true;
  startTime = performance.now();
  timerFace.classList.add("running");
  startButton.textContent = "STOP";
  timerHint.textContent = "Solving... press any key or tap STOP.";
  messageLine.textContent = "";
  tick();
}

function stopTimer() {
  if (!running) return;
  running = false;
  cancelAnimationFrame(tickId);
  timerFace.classList.remove("running");

  const elapsed = (performance.now() - startTime) / 1000;
  const previousBest = getBest();
  const solve = {
    id: uid(),
    time: Number(elapsed.toFixed(3)),
    createdAt: new Date().toISOString()
  };

  activeSolves().push(solve);
  saveState();
  timerDisplay.textContent = formatTime(solve.time);
  startButton.innerHTML = `INSPECT <span>Space</span>`;
  timerHint.textContent = "Press Space for inspection. Double tap Space to start the next solve.";

  if (solve.time < WORLD_RECORD) {
    messageLine.textContent = "YOU ARE THE WORLD CHAMPION";
    championBurst.classList.add("active");
    window.setTimeout(() => championBurst.classList.remove("active"), 2900);
  } else if (previousBest === null || solve.time < previousBest) {
    messageLine.textContent = "YOU BROKE YOUR RECORD KEEP GOING";
    recordBurst.classList.remove("active");
    void recordBurst.offsetWidth;
    recordBurst.classList.add("active");
    window.setTimeout(() => recordBurst.classList.remove("active"), 2600);
  } else {
    messageLine.textContent = `Saved solve #${activeSolves().length}: ${formatTime(solve.time)} seconds.`;
  }

  render();
}

function tick() {
  timerDisplay.textContent = formatTime((performance.now() - startTime) / 1000);
  tickId = requestAnimationFrame(tick);
}

function startInspection() {
  if (authGate.classList.contains("active")) return;
  if (running || inspecting || deleteDialog.open) return;
  inspecting = true;
  inspectionStartedAt = performance.now();
  inspectionBeeped = false;
  lastSpaceTap = 0;
  timerFace.classList.add("running");
  startButton.innerHTML = `DOUBLE SPACE <span>Start</span>`;
  timerHint.textContent = "Inspection: double tap Space when you are ready.";
  messageLine.textContent = "15 seconds inspection";
  inspectionTick();
}

function stopInspection() {
  if (!inspecting) return;
  inspecting = false;
  cancelAnimationFrame(inspectionId);
  timerFace.classList.remove("running");
  inspectionBeeped = false;
}

function inspectionTick() {
  const elapsed = (performance.now() - inspectionStartedAt) / 1000;
  const remaining = Math.max(0, 15 - elapsed);
  timerDisplay.textContent = remaining.toFixed(0);
  messageLine.textContent = remaining > 0 ? `${remaining.toFixed(0)} seconds inspection` : "Start now";

  if (!inspectionBeeped && remaining <= 3) {
    inspectionBeeped = true;
    playBeep();
  }

  if (inspecting) {
    inspectionId = requestAnimationFrame(inspectionTick);
  }
}

function playBeep() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  const context = new AudioContext();
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = "sine";
  oscillator.frequency.value = 880;
  gain.gain.setValueAtTime(0.001, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.28, context.currentTime + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.22);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + 0.24);
}

function askDelete(id) {
  const solve = activeSolves().find((item) => item.id === id);
  if (!solve) return;
  pendingDeleteId = id;
  deleteTimeText.textContent = `Delete ${formatTime(solve.time)} seconds?`;
  deleteDialog.showModal();
}

function generateScramble() {
  const faces = ["R", "L", "U", "D", "F", "B"];
  const suffixes = ["", "'", "2"];
  const moves = [];
  let previous = "";

  while (moves.length < 20) {
    const face = faces[Math.floor(Math.random() * faces.length)];
    if (face === previous) continue;
    previous = face;
    moves.push(face + suffixes[Math.floor(Math.random() * suffixes.length)]);
  }

  scrambleText.textContent = moves.join(" ");
}

function animateBackgroundPuzzles(forceSolved = false) {
  backgroundPuzzles.forEach((puzzle, index) => {
    puzzle.classList.toggle("solved", forceSolved);
    puzzle.style.setProperty("--turn-x", `${forceSolved ? 0 : Math.floor(Math.random() * 7 - 3) * 18}deg`);
    puzzle.style.setProperty("--turn-y", `${forceSolved ? 0 : Math.floor(Math.random() * 7 - 3) * 22}deg`);
    puzzle.style.setProperty("--turn-z", `${forceSolved ? 0 : Math.floor(Math.random() * 7 - 3) * 12}deg`);
    puzzle.style.setProperty("--float-delay", `${index * -1.4}s`);
  });
}

document.addEventListener("keydown", (event) => {
  if (authGate.classList.contains("active")) return;
  if (event.repeat || deleteDialog.open || event.ctrlKey || event.metaKey || event.altKey) return;
  if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
  if (event.code !== "Space") return;
  event.preventDefault();
  if (running) {
    stopTimer();
    return;
  }
  if (!inspecting) {
    startInspection();
    return;
  }

  const now = performance.now();
  if (now - lastSpaceTap < 650) {
    lastSpaceTap = 0;
    startTimer();
  } else {
    lastSpaceTap = now;
    timerHint.textContent = "Tap Space one more time to start.";
  }
});

timerFace.addEventListener("click", () => {
  if (running) stopTimer();
  else if (!inspecting) startInspection();
});

startButton.addEventListener("click", () => {
  if (running) stopTimer();
  else if (!inspecting) startInspection();
});

timesList.addEventListener("dblclick", (event) => {
  const chip = event.target.closest(".time-chip");
  if (chip) askDelete(chip.dataset.id);
});

deleteDialog.addEventListener("close", () => {
  if (deleteDialog.returnValue === "yes" && pendingDeleteId === "__all__") {
    activeProfile().solves = [];
    saveState();
    timerDisplay.textContent = "0.00";
    messageLine.textContent = "All times removed.";
    render();
  } else if (deleteDialog.returnValue === "yes" && pendingDeleteId) {
    activeProfile().solves = activeSolves().filter((solve) => solve.id !== pendingDeleteId);
    saveState();
    messageLine.textContent = "Time removed.";
    render();
  }
  pendingDeleteId = null;
});

clearAll.addEventListener("click", () => {
  if (!activeSolves().length) return;
  pendingDeleteId = "__all__";
  deleteTimeText.textContent = `Delete every saved solve for ${activeProfile().name}?`;
  deleteDialog.showModal();
});

profileSelect.addEventListener("change", () => {
  state.activeProfileId = profileSelect.value;
  saveState();
  timerDisplay.textContent = "0.00";
  messageLine.textContent = `Loaded ${activeProfile().name}.`;
  render();
});

addProfile.addEventListener("click", () => {
  const name = profileName.value.trim() || `Cuber ${state.profiles.length + 1}`;
  const profile = { id: uid(), name, solves: [] };
  state.profiles.push(profile);
  state.activeProfileId = profile.id;
  profileName.value = "";
  saveState();
  timerDisplay.textContent = "0.00";
  messageLine.textContent = `${name} is ready.`;
  render();
});

deleteProfile.addEventListener("click", () => {
  if (state.profiles.length === 1) {
    messageLine.textContent = "Keep at least one profile.";
    return;
  }
  const removedName = activeProfile().name;
  if (!confirm(`Delete the ${removedName} profile and all its times?`)) return;
  state.profiles = state.profiles.filter((profile) => profile.id !== state.activeProfileId);
  state.activeProfileId = state.profiles[0].id;
  saveState();
  timerDisplay.textContent = "0.00";
  messageLine.textContent = `${removedName} profile deleted.`;
  render();
});

newScramble.addEventListener("click", generateScramble);
mobileNewScramble.addEventListener("click", generateScramble);
mobileJumpTimes.addEventListener("click", () => {
  historySection.scrollIntoView({ behavior: "smooth", block: "start" });
});

async function openAccount() {
  const username = authUsername.value.trim();
  const password = authPassword.value;
  if (username.length < 3 || password.length < 4) {
    authNote.textContent = "Use at least 3 letters for the username and 4 characters for the password.";
    return;
  }

  if (firebaseReady) {
    const email = usernameToEmail(username);
    try {
      const result = await auth.signInWithEmailAndPassword(email, password);
      currentCloudUser = result.user;
    } catch (error) {
      if (error.code !== "auth/user-not-found" && error.code !== "auth/invalid-credential") {
        authNote.textContent = error.message || "Could not open that account.";
        return;
      }
      try {
        const result = await auth.createUserWithEmailAndPassword(email, password);
        currentCloudUser = result.user;
      } catch (createError) {
        authNote.textContent = createError.code === "auth/email-already-in-use"
          ? "Wrong password for that username."
          : createError.message || "Could not create that account.";
        return;
      }
    }

    await loadCloudState(username);
    authPassword.value = "";
    authGate.classList.remove("active");
    document.querySelector(".app-shell").style.display = "";
    bootApp();
    window.location.hash = "timerPanel";
    document.getElementById("timerPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  const accounts = loadAccounts();
  const passwordHash = await hashPassword(password);
  if (accounts[username] && accounts[username].passwordHash !== passwordHash) {
    authNote.textContent = "Wrong password for that username.";
    return;
  }

  if (!accounts[username]) {
    accounts[username] = {
      passwordHash,
      state: defaultStateFor(username),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    saveAccounts(accounts);
  }

  currentAccountName = username;
  localStorage.setItem(ACTIVE_ACCOUNT_KEY, username);
  state = accounts[username].state;
  authPassword.value = "";
  authGate.classList.remove("active");
  document.querySelector(".app-shell").style.display = "";
  bootApp();
  window.location.hash = "timerPanel";
  document.getElementById("timerPanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

accountDone.addEventListener("click", openAccount);
authPassword.addEventListener("keydown", (event) => {
  if (event.key === "Enter") openAccount();
});
authUsername.addEventListener("keydown", (event) => {
  if (event.key === "Enter") authPassword.focus();
});

signOutButton.addEventListener("click", () => {
  currentAccountName = "";
  currentCloudUser = null;
  if (auth) auth.signOut();
  localStorage.removeItem(ACTIVE_ACCOUNT_KEY);
  authGate.classList.add("active");
});

function bootApp() {
  render();
  generateScramble();
  animateBackgroundPuzzles();
  if (firebaseReady) watchCloudLeaderboard();
  else renderLeaderboard();
}

if (firebaseReady) {
  auth.onAuthStateChanged(async (user) => {
    currentCloudUser = user;
    if (!user) {
      authGate.classList.add("active");
      return;
    }
    await loadCloudState(currentAccountName || "SpeedyCuber");
    authGate.classList.remove("active");
    bootApp();
  });
} else if (getCurrentAccount()) {
  authGate.classList.remove("active");
  bootApp();
} else {
  authGate.classList.add("active");
  authNote.textContent = "Firebase is not configured yet. This will use local accounts until firebase-config.js has your project keys.";
}

setInterval(() => animateBackgroundPuzzles(false), 2400);
setInterval(() => {
  animateBackgroundPuzzles(true);
  window.setTimeout(() => animateBackgroundPuzzles(false), 4200);
}, 60000);

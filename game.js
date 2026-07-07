'use strict';

const COLS = 10;
const ROWS = 20;
const BLOCK = 30;

const COLORS = [
  null,
  '#4dd0e1', // I - cyan
  '#ffd54f', // O - yellow
  '#ba68c8', // T - purple
  '#81c784', // S - green
  '#e57373', // Z - red
  '#90caf9', // J - pale blue
  '#ffb74d', // L - orange
];

const PIECES = [
  null,
  [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // I
  [[2,2],[2,2]],                               // O
  [[0,3,0],[3,3,3],[0,0,0]],                  // T
  [[0,4,4],[4,4,0],[0,0,0]],                  // S
  [[5,5,0],[0,5,5],[0,0,0]],                  // Z
  [[6,0,0],[6,6,6],[0,0,0]],                  // J
  [[0,0,7],[7,7,7],[0,0,0]],                  // L
];

const LINE_SCORES = [0, 100, 300, 500, 800];
const HS_KEY    = 'tetris.highscores';
const COMBO_KEY = 'tetris.bestCombo';
const LINES_KEY = 'tetris.maxLines';
const MAX_HS    = 5;

// DOM refs
const canvas    = document.getElementById('board');
const ctx       = canvas.getContext('2d');
const nextCanvas = document.getElementById('next-canvas');
const nextCtx   = nextCanvas.getContext('2d');
const scoreEl   = document.getElementById('score');
const linesEl   = document.getElementById('lines');
const levelEl   = document.getElementById('level');
const overlay   = document.getElementById('overlay');

// Overlay sections
const startScreen    = document.getElementById('start-screen');
const gameoverScreen = document.getElementById('gameover-screen');
const pauseScreen    = document.getElementById('pause-screen');

// Start screen elements
const startHsBody  = document.getElementById('start-hs-body');
const startStats   = document.getElementById('start-stats');
const playBtn      = document.getElementById('play-btn');
const resetBtnStart = document.getElementById('reset-btn-start');

// Game over elements
const overlayTitle         = document.getElementById('overlay-title');
const overlayScore         = document.getElementById('overlay-score');
const gameoverSessionStats = document.getElementById('gameover-session-stats');
const nameEntry            = document.getElementById('name-entry');
const playerNameInput      = document.getElementById('player-name');
const saveBtn              = document.getElementById('save-btn');
const gameoverHsBody       = document.getElementById('gameover-hs-body');
const restartBtn           = document.getElementById('restart-btn');
const resetBtnGameover     = document.getElementById('reset-btn-gameover');

// Game state
let board, current, next, score, lines, level, paused, gameOver;
let lastTime, dropAccum, dropInterval, animId;
let combo, bestComboSession;

// ---- localStorage helpers ----

function lsGet(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw !== null ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function lsSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) { /* private mode or quota */ }
}

function loadHighScores() {
  return lsGet(HS_KEY, []);
}

function saveHighScores(hs) {
  lsSet(HS_KEY, hs);
}

function qualifiesForHighScores(s) {
  const hs = loadHighScores();
  return hs.length < MAX_HS || s > hs[hs.length - 1].score;
}

function insertHighScore(name, s, l) {
  const hs = loadHighScores();
  hs.push({ name, score: s, lines: l });
  hs.sort((a, b) => b.score - a.score);
  const trimmed = hs.slice(0, MAX_HS);
  saveHighScores(trimmed);
  return trimmed;
}

function resetAllRecords() {
  try {
    localStorage.removeItem(HS_KEY);
    localStorage.removeItem(COMBO_KEY);
    localStorage.removeItem(LINES_KEY);
  } catch (e) { /* ignore */ }
}

// ---- UI helpers ----

function showSection(section) {
  startScreen.classList.add('hidden');
  gameoverScreen.classList.add('hidden');
  pauseScreen.classList.add('hidden');
  if (section) section.classList.remove('hidden');
  overlay.classList.remove('hidden');
}

function hideOverlay() {
  overlay.classList.add('hidden');
  startScreen.classList.add('hidden');
  gameoverScreen.classList.add('hidden');
  pauseScreen.classList.add('hidden');
}

function buildHsRows(tbody, hs, highlightScore) {
  tbody.innerHTML = '';
  if (!hs.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 4;
    td.textContent = 'Sin registros';
    td.style.color = '#555';
    td.style.fontStyle = 'italic';
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }
  hs.forEach((entry, i) => {
    const tr = document.createElement('tr');
    if (highlightScore !== undefined && entry.score === highlightScore) {
      tr.classList.add('hs-new');
    }
    tr.innerHTML = `<td>${i + 1}</td><td>${entry.name}</td><td>${entry.score.toLocaleString()}</td><td>${entry.lines}</td>`;
    tbody.appendChild(tr);
  });
}

function buildStatsEl(container, bestCombo, maxLines) {
  container.innerHTML = `
    <div class="hs-stat">
      <span class="hs-stat-label">Mejor combo:</span>
      <span class="hs-stat-value">${bestCombo}</span>
    </div>
    <div class="hs-stat">
      <span class="hs-stat-label">Líneas máx.:</span>
      <span class="hs-stat-value">${maxLines}</span>
    </div>
  `;
}

function showStartScreen() {
  const hs = loadHighScores();
  const bestCombo = lsGet(COMBO_KEY, 0);
  const maxLines  = lsGet(LINES_KEY, 0);
  buildHsRows(startHsBody, hs);
  buildStatsEl(startStats, bestCombo, maxLines);
  showSection(startScreen);
}

// ---- Core game functions ----

function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}

function randomPiece() {
  const type = Math.floor(Math.random() * 7) + 1;
  const shape = PIECES[type].map(row => [...row]);
  return { type, shape, x: Math.floor(COLS / 2) - Math.floor(shape[0].length / 2), y: 0 };
}

function collide(shape, ox, oy) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = ox + c;
      const ny = oy + r;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx]) return true;
    }
  }
  return false;
}

function rotateCW(shape) {
  const rows = shape.length, cols = shape[0].length;
  const result = Array.from({ length: cols }, () => new Array(rows).fill(0));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      result[c][rows - 1 - r] = shape[r][c];
  return result;
}

function tryRotate() {
  const rotated = rotateCW(current.shape);
  const kicks = [0, -1, 1, -2, 2];
  for (const kick of kicks) {
    if (!collide(rotated, current.x + kick, current.y)) {
      current.shape = rotated;
      current.x += kick;
      return;
    }
  }
}

function merge() {
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        board[current.y + r][current.x + c] = current.shape[r][c];
}

function clearLines() {
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r].every(v => v !== 0)) {
      board.splice(r, 1);
      board.unshift(new Array(COLS).fill(0));
      cleared++;
      r++;
    }
  }
  if (cleared) {
    lines += cleared;
    score += (LINE_SCORES[cleared] || 0) * level;
    level = Math.floor(lines / 10) + 1;
    dropInterval = Math.max(100, 1000 - (level - 1) * 90);
    combo++;
    bestComboSession = Math.max(bestComboSession, combo);
    updateHUD();
  }
  return cleared;
}

function ghostY() {
  let gy = current.y;
  while (!collide(current.shape, current.x, gy + 1)) gy++;
  return gy;
}

function hardDrop() {
  const gy = ghostY();
  score += (gy - current.y) * 2;
  current.y = gy;
  lockPiece();
}

function softDrop() {
  if (!collide(current.shape, current.x, current.y + 1)) {
    current.y++;
    score += 1;
    updateHUD();
  } else {
    lockPiece();
  }
}

function lockPiece() {
  merge();
  const cleared = clearLines();
  if (cleared === 0) combo = 0;
  spawn();
}

function spawn() {
  current = next;
  next = randomPiece();
  if (collide(current.shape, current.x, current.y)) {
    endGame();
  }
  drawNext();
}

function updateHUD() {
  scoreEl.textContent = score.toLocaleString();
  linesEl.textContent = lines;
  levelEl.textContent = level;
}

function drawBlock(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  const color = COLORS[colorIndex];
  context.globalAlpha = alpha ?? 1;
  context.fillStyle = color;
  context.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
  // highlight
  context.fillStyle = 'rgba(255,255,255,0.12)';
  context.fillRect(x * size + 1, y * size + 1, size - 2, 4);
  context.globalAlpha = 1;
}

function drawGrid() {
  ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue('--grid-color').trim();
  ctx.lineWidth = 0.5;
  for (let c = 1; c < COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(c * BLOCK, 0);
    ctx.lineTo(c * BLOCK, ROWS * BLOCK);
    ctx.stroke();
  }
  for (let r = 1; r < ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * BLOCK);
    ctx.lineTo(COLS * BLOCK, r * BLOCK);
    ctx.stroke();
  }
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();

  // board
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      drawBlock(ctx, c, r, board[r][c], BLOCK);

  // ghost
  const gy = ghostY();
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        drawBlock(ctx, current.x + c, gy + r, current.shape[r][c], BLOCK, 0.2);

  // current piece
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      drawBlock(ctx, current.x + c, current.y + r, current.shape[r][c], BLOCK);
}

function drawNext() {
  const NB = 30;
  nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  const shape = next.shape;
  const offX = Math.floor((4 - shape[0].length) / 2);
  const offY = Math.floor((4 - shape.length) / 2);
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      drawBlock(nextCtx, offX + c, offY + r, shape[r][c], NB);
}

function endGame() {
  gameOver = true;
  cancelAnimationFrame(animId);

  // Persist all-time records
  const prevBestCombo = lsGet(COMBO_KEY, 0);
  const prevMaxLines  = lsGet(LINES_KEY, 0);
  if (bestComboSession > prevBestCombo) lsSet(COMBO_KEY, bestComboSession);
  if (lines > prevMaxLines)            lsSet(LINES_KEY, lines);

  overlayTitle.textContent = 'GAME OVER';
  overlayScore.textContent = `Puntuación: ${score.toLocaleString()}`;

  // Show session stats
  buildStatsEl(gameoverSessionStats, bestComboSession, lines);

  // Check if qualifies for high scores
  if (qualifiesForHighScores(score)) {
    nameEntry.classList.remove('hidden');
    playerNameInput.value = '';
    // Defer focus slightly so the overlay is visible first
    setTimeout(() => playerNameInput.focus(), 50);
  } else {
    nameEntry.classList.add('hidden');
    const hs = loadHighScores();
    buildHsRows(gameoverHsBody, hs);
  }

  showSection(gameoverScreen);
}

function saveAndShowHs() {
  const name = playerNameInput.value.trim() || 'AAA';
  const hs = insertHighScore(name, score, lines);
  nameEntry.classList.add('hidden');
  buildHsRows(gameoverHsBody, hs, score);
}

function togglePause() {
  if (gameOver) return;
  paused = !paused;
  if (!paused) {
    hideOverlay();
    lastTime = performance.now();
    loop(lastTime);
  } else {
    cancelAnimationFrame(animId);
    showSection(pauseScreen);
  }
}

function loop(ts) {
  const dt = ts - lastTime;
  lastTime = ts;
  dropAccum += dt;
  if (dropAccum >= dropInterval) {
    dropAccum = 0;
    if (!collide(current.shape, current.x, current.y + 1)) {
      current.y++;
    } else {
      lockPiece();
    }
  }
  if (gameOver) return;
  draw();
  animId = requestAnimationFrame(loop);
}

function init() {
  board = createBoard();
  score = 0;
  lines = 0;
  level = 1;
  paused = false;
  gameOver = false;
  combo = 0;
  bestComboSession = 0;
  dropInterval = 1000;
  dropAccum = 0;
  lastTime = performance.now();
  next = randomPiece();
  spawn();
  updateHUD();
  hideOverlay();
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

// ---- Event listeners ----

playBtn.addEventListener('click', init);

restartBtn.addEventListener('click', init);

saveBtn.addEventListener('click', saveAndShowHs);

playerNameInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') saveAndShowHs();
});

resetBtnStart.addEventListener('click', () => {
  resetAllRecords();
  showStartScreen();
});

resetBtnGameover.addEventListener('click', () => {
  resetAllRecords();
  // Rebuild high scores table (now empty)
  buildHsRows(gameoverHsBody, []);
  buildStatsEl(gameoverSessionStats, bestComboSession, lines);
});

document.addEventListener('keydown', e => {
  if (e.code === 'KeyP') { togglePause(); return; }
  if (paused || gameOver) return;
  switch (e.code) {
    case 'ArrowLeft':
      if (!collide(current.shape, current.x - 1, current.y)) current.x--;
      break;
    case 'ArrowRight':
      if (!collide(current.shape, current.x + 1, current.y)) current.x++;
      break;
    case 'ArrowDown':
      softDrop();
      break;
    case 'ArrowUp':
    case 'KeyX':
      tryRotate();
      break;
    case 'Space':
      e.preventDefault();
      hardDrop();
      break;
  }
  updateHUD();
});

const themeToggle = document.getElementById('theme-toggle');
themeToggle.addEventListener('change', () => {
  document.body.classList.toggle('light-mode', themeToggle.checked);
  if (!gameOver && !paused) draw();
});

// Show start screen on page load instead of auto-starting
showStartScreen();

// Water Drop — Core MVP + Campus Challenge (vanilla JS + Canvas)
(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const W = () => canvas.width;
  const H = () => canvas.height;

  // HUD elements
  const scoreEl = document.getElementById('score');
  const streakEl = document.getElementById('streak');
  const missesEl = document.getElementById('misses');
  const timerEl = document.getElementById('timer');
  const toasts = document.getElementById('toasts');
  const startModal = document.getElementById('startModal');
  const betweenModal = document.getElementById('betweenModal');
  const gameOverModal = document.getElementById('gameOverModal');
  const howModal = document.getElementById('howModal');
  const startBtn = document.getElementById('startBtn');
  const howBtn = document.getElementById('howBtn');
  const challengeBanner = document.getElementById('challengeBanner');
  const fieldNoteEl = document.getElementById('fieldNote');
  const nextChallengeBtn = document.getElementById('nextChallengeBtn');
  const shareBtn = document.getElementById('shareBtn');
  const shareBtn2 = document.getElementById('shareBtn2');
  const restartBtn = document.getElementById('restartBtn');

  // Game state
  const state = {
    running: false,
    timeLeft: 60,
    lastTs: 0,
    spawnCooldown: 0,
    spawnEvery: 700, // ms; scales during play
    score: 0,
    streak: 0,
    misses: 0,
    lastBadTapAt: -Infinity,
    difficultyStepEvery: 8000, // ms
    lastDiffUpAt: 0,
    drops: [],
    effects: [],
    contamination: 0, // 0..1
    missionIndex: 0,
    missionActive: null,
    missions: [],
    roundCompletedMissions: 0
  };

  const TAU = Math.PI * 2;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const rand = (min, max) => Math.random() * (max - min) + min;

  // Facts to rotate into toasts and between-round notes (keep short)
  const DID_YOU_KNOW = [
    "Surface water can carry pathogens—filtration and chlorination matter.",
    "Distance to a safe source affects school attendance and livelihoods.",
    "Maintenance is as vital as installation for long-term water access.",
    "Clean storage prevents re-contamination after collection.",
    "Gravity-fed systems can reduce energy costs for rural communities.",
    "Local leadership increases the success of water projects."
  ];

  // Campus Challenge missions
  // Keep these simple and skill-teaching.
  const MISSION_DEFS = [
    {
      key: 'collectN',
      text: n => `Collect ${n} clean drops.`,
      setup: s => { s.mGoal = 20; s.mProgress = 0; },
      update: (s, ev) => { if (ev === 'goodTap') s.mProgress++; },
      done: s => s.mProgress >= s.mGoal,
      note: "Collection is step one—safe treatment makes water drinkable."
    },
    {
      key: 'noBadForT',
      text: t => `Avoid tapping pollutants for ${t}s.`,
      setup: s => { s.mGoalT = 15; s.mSinceBad = 0; },
      tick: (s, dt) => { s.mSinceBad += dt/1000; },
      update: (s, ev) => { if (ev === 'badTap') s.mSinceBad = 0; },
      done: s => s.mSinceBad >= s.mGoalT,
      note: "Quality control prevents contamination—attention matters."
    },
    {
      key: 'reachStreak',
      text: n => `Reach a streak of ${n}.`,
      setup: s => { s.mGoal = 10; },
      done: s => s.streak >= s.mGoal,
      note: "Consistency increases capacity, just like reliable funding."
    },
    {
      key: 'surviveT',
      text: t => `Survive ${t}s as flow increases.`,
      setup: s => { s.mGoalT = 20; s.mTime = 0; },
      tick: (s, dt) => { s.mTime += dt/1000; },
      done: s => s.mTime >= s.mGoalT,
      note: "Systems must keep up with demand during peak use."
    },
    {
      key: 'reachScore',
      text: n => `Hit a score of ${n}.`,
      setup: s => { s.mGoal = 30; },
      done: s => s.score >= s.mGoal,
      note: "Output grows when waste is minimized and skills compound."
    }
  ];

  // Modal helpers
  function showModal(el){ el.classList.add('show'); }
  function hideModal(el){ el.classList.remove('show'); }
  document.body.addEventListener('click', (e) => {
    const closeSel = e.target.getAttribute('data-close');
    if (closeSel){
      const el = document.querySelector(closeSel);
      if (el) hideModal(el);
    }
  });

  function setBanner(text){ challengeBanner.textContent = text; }

  function toast(msg, type='good', ttl=1500){
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.innerHTML = `<div class="msg">${msg}</div>`;
    toasts.appendChild(t);
    setTimeout(() => { t.remove(); }, ttl);
  }

  function resetGame(){
    state.running = false;
    state.timeLeft = 60;
    state.lastTs = 0;
    state.spawnCooldown = 0;
    state.spawnEvery = 700;
    state.score = 0;
    state.streak = 0;
    state.misses = 0;
    state.lastBadTapAt = -Infinity;
    state.lastDiffUpAt = 0;
    state.drops = [];
    state.effects = [];
    state.contamination = 0;
    state.missionIndex = 0;
    state.roundCompletedMissions = 0;
    prepareMission(0);
    updateHUD();
    draw(); // clear
  }

  function prepareMission(idx){
    const order = [0,1,2,3,4]; // static order for now
    const def = MISSION_DEFS[order[idx % order.length]];
    state.missionActive = { def };
    def.setup?.(state);
    setBanner(def.text?.(state.mGoal || state.mGoalT || state.mGoal || state.mGoalT || state.mGoal) || "Complete the mission.");
  }

  function completeMission(){
    state.roundCompletedMissions++;
    fieldNoteEl.textContent = state.missionActive.def.note + " " + DID_YOU_KNOW[Math.floor(Math.random() * DID_YOU_KNOW.length)];
    showModal(betweenModal);
  }

  nextChallengeBtn.addEventListener('click', () => {
    hideModal(betweenModal);
    state.missionIndex++;
    prepareMission(state.missionIndex);
  });

  // Entity: drop
  function spawnDrop(){
    const isBad = Math.random() < badChance();
    const radius = isBad ? rand(12, 16) : rand(14, 18);
    const x = rand(radius + 6, W() - radius - 6);
    const y = -radius - 10;
    const vy = rand(90, 150) + flowSpeedBonus();
    const drop = { x, y, r: radius, vy, bad: isBad, removed: false };
    state.drops.push(drop);
  }

  function badChance(){
    // Scale slightly with time to keep challenge
    const t = 60 - state.timeLeft;
    return clamp(0.18 + t * 0.004, 0.18, 0.45);
  }

  function flowSpeedBonus(){
    return clamp(state.streak * 3, 0, 120); // faster as streak grows
  }

  function updateHUD(){
    scoreEl.textContent = state.score;
    streakEl.textContent = state.streak;
    missesEl.textContent = state.misses;
    timerEl.textContent = Math.ceil(state.timeLeft);
  }

  function worldToCanvasPoint(clientX, clientY){
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY
    };
  }

  function handlePointer(clientX, clientY){
    if (!state.running) return;
    const p = worldToCanvasPoint(clientX, clientY);
    // hit topmost drop (iterate from end)
    for (let i = state.drops.length - 1; i >= 0; i--){
      const d = state.drops[i];
      const dx = p.x - d.x, dy = p.y - d.y;
      if (dx*dx + dy*dy <= d.r*d.r){
        d.removed = true;
        if (d.bad){
          state.score = Math.max(0, state.score - 2);
          state.streak = 0;
          state.lastBadTapAt = performance.now();
          toast("Pollutant tapped (–2)", "bad");
          missionEvent('badTap');
        } else {
          state.score += 1;
          state.streak += 1;
          spawnSplash(d.x, d.y, d.bad ? 'bad' : 'good');
          toast("+1 clean drop", "good", 900);
          missionEvent('goodTap');
        }
        updateHUD();
        return;
      }
    }
  }

  canvas.addEventListener('pointerdown', e => {
    handlePointer(e.clientX, e.clientY);
  }, {passive: true});

  // Effects
  function spawnSplash(x, y, kind){
    state.effects.push({ x, y, r: 4, t: 0, kind });
  }

  function updateEffects(dt){
    for (const e of state.effects){
      e.t += dt;
      e.r += dt * 0.02;
    }
    state.effects = state.effects.filter(e => e.t < 300);
  }

  function drawEffects(){
    for (const e of state.effects){
      const alpha = 1 - (e.t / 300);
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r, 0, TAU);
      ctx.strokeStyle = e.kind === 'bad' ? `rgba(239,68,68,${alpha})` : `rgba(45,156,219,${alpha})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  function tick(ts){
    if (!state.running) return;
    if (!state.lastTs) state.lastTs = ts;
    const dt = ts - state.lastTs;
    state.lastTs = ts;

    // time
    state.timeLeft -= dt/1000;
    if (state.timeLeft <= 0){
      state.timeLeft = 0;
      endRound();
      return;
    }

    // difficulty ramp
    if (ts - state.lastDiffUpAt > state.difficultyStepEvery){
      state.lastDiffUpAt = ts;
      state.spawnEvery = Math.max(320, state.spawnEvery - 40);
    }

    // mission ticking
    state.missionActive?.def.tick?.(state, dt);

    // spawn
    state.spawnCooldown -= dt;
    if (state.spawnCooldown <= 0){
      spawnDrop();
      state.spawnCooldown = state.spawnEvery * (0.7 + Math.random()*0.6);
    }

    // move drops
    const groundY = H() - 36; // visual ground zone
    for (const d of state.drops){
      d.y += d.vy * (dt/1000);
      if (d.y + d.r >= groundY && !d.removed){
        d.removed = true;
        if (d.bad){
          state.misses += 1;
          state.score = Math.max(0, state.score - 1);
          state.contamination = Math.min(1, state.contamination + 0.3);
          toast("Pollutant hit ground (–1)", "bad");
          missionEvent('badGround');
        } else {
          // missed clean drop: no score change, but lose streak
          state.streak = 0;
        }
        updateHUD();
      }
    }
    state.drops = state.drops.filter(d => !d.removed && d.y - d.r < H()+4);

    // contamination decay
    state.contamination = Math.max(0, state.contamination - dt/3000);

    // effects
    updateEffects(dt);

    // mission completion?
    if (state.missionActive && state.missionActive.def.done(state)){
      completeMission();
      // pause progress toward next until user continues mission progression
      state.missionActive = null;
      setBanner("Mission complete! Check the field note.");
    }

    // draw
    draw();

    requestAnimationFrame(tick);
    updateHUD();
  }

  function missionEvent(ev){
    state.missionActive?.def.update?.(state, ev);
  }

  function draw(){
    // background
    ctx.clearRect(0,0,W(),H());
    // soft ground
    const gh = 30 + state.contamination * 20;
    ctx.fillStyle = `rgba(100, 116, 139, ${0.10 + state.contamination*0.15})`;
    ctx.fillRect(0, H()-gh, W(), gh);

    // drops
    for (const d of state.drops){
      const grad = ctx.createRadialGradient(d.x-d.r*0.3, d.y-d.r*0.3, 2, d.x, d.y, d.r);
      if (d.bad){
        grad.addColorStop(0, 'rgba(107,114,128,1)');
        grad.addColorStop(1, 'rgba(75,85,99,1)');
      } else {
        grad.addColorStop(0, 'rgba(89,182,255,1)');
        grad.addColorStop(1, 'rgba(45,156,219,1)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, TAU);
      ctx.fill();

      // tiny highlight
      ctx.beginPath();
      ctx.arc(d.x - d.r*0.35, d.y - d.r*0.35, d.r*0.25, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fill();

      if (d.bad){
        // subtle 'X' mark
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(d.x - d.r*0.4, d.y - d.r*0.4);
        ctx.lineTo(d.x + d.r*0.4, d.y + d.r*0.4);
        ctx.moveTo(d.x + d.r*0.4, d.y - d.r*0.4);
        ctx.lineTo(d.x - d.r*0.4, d.y + d.r*0.4);
        ctx.stroke();
      }
    }

    // effects
    drawEffects();

    // overlay timer ring (subtle)
    const tNorm = state.timeLeft / 60;
    const cx = 36, cy = 36, rr = 20;
    ctx.beginPath();
    ctx.arc(cx, cy, rr, -Math.PI/2, -Math.PI/2 + TAU*tNorm);
    ctx.strokeStyle = 'rgba(45,156,219,0.35)';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  function startRound(){
    hideModal(startModal);
    hideModal(betweenModal);
    hideModal(gameOverModal);
    resetGame();
    state.running = true;
    state.lastTs = 0;
    requestAnimationFrame(tick);
  }

  function endRound(){
    state.running = false;
    setBanner("Round complete — great work!");
    const stats = `Score: ${state.score} • Streak: ${state.streak} • Misses: ${state.misses} • Missions completed: ${state.roundCompletedMissions}`;
    document.getElementById('finalStats').textContent = stats;
    showModal(gameOverModal);
  }

  function shareScore(){
    const text = `I just scored ${state.score} in Water Drop and completed ${state.roundCompletedMissions} campus missions!`;
    if (navigator.share){
      navigator.share({ text }).catch(()=>{});
    } else {
      navigator.clipboard?.writeText(text);
      toast("Score copied to clipboard", "good");
    }
  }

  // Buttons
  startBtn.addEventListener('click', startRound);
  howBtn.addEventListener('click', () => showModal(howModal));
  shareBtn.addEventListener('click', shareScore);
  shareBtn2.addEventListener('click', shareScore);
  restartBtn.addEventListener('click', startRound);

  // Resize handling: keep fixed internal resolution, adapt CSS size only
  function onResize(){
    // Keep canvas pixel size as set; CSS scales it. If you want DPR scaling, implement here.
  }
  window.addEventListener('resize', onResize);

  // Boot
  showModal(startModal);
  setBanner("Tap clean drops, avoid pollutants. Finish missions for field notes.");
  draw();
})();
(function () {
  const heroSection = document.getElementById('song-hero');
  const heroCanvas = document.getElementById('songHeroCanvas');
  if (!heroSection || !heroCanvas) return;

  const hCtx = heroCanvas.getContext('2d');
  const htmlEl = document.documentElement;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function getTheme() {
    return htmlEl.getAttribute('data-theme') === 'night' ? 'night' : 'day';
  }

  let theme = getTheme();
  const observer = new MutationObserver(() => {
    theme = getTheme();
  });
  observer.observe(htmlEl, { attributes: true, attributeFilter: ['data-theme'] });

  let w = 1200;
  let h = 620;
  const ptr = { x: 0, y: 0, vx: 0, vy: 0, active: false, smoothSpd: 0 };

  // =========================================================================
  // DAY STATE — Ru Celadon Hidden Ice-Crackle (隐纹) + Expanding Water Ripples
  // =========================================================================
  let baseFacets = [];
  let iceFacets = [];
  let waterRipples = [];
  let lastRippleX = null;
  let lastRippleY = null;
  let lastMoveTime = 0;
  let lastPauseRippleTime = 0;
  const MAX_FACETS = 64;
  const MAX_RIPPLES = 12;

  function polygonCentroid(pts) {
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < pts.length; i++) {
      sx += pts[i].x;
      sy += pts[i].y;
    }
    return { x: sx / pts.length, y: sy / pts.length };
  }

  function createFacet(pts, born, holdMs, fadeMs, isOuter) {
    const c = polygonCentroid(pts);
    const tiltAng = Math.random() * Math.PI * 2;
    return {
      pts,
      cx: c.x,
      cy: c.y,
      nx: Math.cos(tiltAng),
      ny: Math.sin(tiltAng),
      phase: Math.random() * Math.PI * 2,
      born,
      holdMs,
      fadeMs,
      tone: Math.random(),
      hasBevel: Math.random() < (isOuter ? 0.44 : 0.32),
      isOuter
    };
  }

  function circumcenter(a, b, c) {
    const D = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
    if (Math.abs(D) < 1e-4) return null;
    const a2 = a.x * a.x + a.y * a.y;
    const b2 = b.x * b.x + b.y * b.y;
    const c2 = c.x * c.x + c.y * c.y;
    return {
      x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / D,
      y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / D
    };
  }

  function buildBaseGlaze() {
    const cols = Math.max(7, Math.round(w / 128));
    const rows = Math.max(5, Math.round(h / 118));
    const pts = [];
    const padCols = cols + 2;
    const padRows = rows + 2;

    for (let j = -1; j <= rows; j++) {
      for (let i = -1; i <= cols; i++) {
        const jx = (Math.random() - 0.5) * 0.58;
        const jy = (Math.random() - 0.5) * 0.58;
        pts.push({
          x: ((i + jx) / (cols - 1)) * w,
          y: ((j + jy) / (rows - 1)) * h
        });
      }
    }

    const siteTris = Array.from({ length: pts.length }, () => []);
    const maxR = Math.hypot(w / cols, h / rows) * 1.45;

    function addTri(ia, ib, ic) {
      const cc = circumcenter(pts[ia], pts[ib], pts[ic]);
      if (!cc) return;
      if (Math.hypot(cc.x - pts[ia].x, cc.y - pts[ia].y) > maxR) return;
      siteTris[ia].push(cc);
      siteTris[ib].push(cc);
      siteTris[ic].push(cc);
    }

    for (let j = 0; j < padRows - 1; j++) {
      for (let i = 0; i < padCols - 1; i++) {
        const a = j * padCols + i;
        const b = a + 1;
        const c = (j + 1) * padCols + i;
        const d = c + 1;
        if (Math.random() > 0.5) {
          addTri(a, b, d);
          addTri(a, d, c);
        } else {
          addTri(a, b, c);
          addTri(b, d, c);
        }
      }
    }

    baseFacets = [];
    for (let s = 0; s < pts.length; s++) {
      const verts = siteTris[s];
      if (verts.length < 4) continue;
      const site = pts[s];
      verts.sort((p1, p2) => Math.atan2(p1.y - site.y, p1.x - site.x) - Math.atan2(p2.y - site.y, p2.x - site.x));
      const c = polygonCentroid(verts);
      if (c.x < -80 || c.x > w + 80 || c.y < -80 || c.y > h + 80) continue;
      const tiltAng = Math.random() * Math.PI * 2;
      baseFacets.push({
        pts: verts,
        cx: c.x,
        cy: c.y,
        nx: Math.cos(tiltAng),
        ny: Math.sin(tiltAng),
        phase: Math.random() * Math.PI * 2,
        tone: Math.random(),
        hasBevel: Math.random() < 0.36
      });
    }
  }

  function spawnWaterRipple(x, y, now, strong) {
    if (theme !== 'day') return;
    waterRipples.push({
      x,
      y,
      born: now,
      maxR: strong ? (310 + Math.random() * 60) : (220 + Math.random() * 75),
      dur: strong ? 2400 : (1750 + Math.random() * 450),
      strength: strong ? 1.0 : 0.78
    });
    if (waterRipples.length > MAX_RIPPLES) {
      waterRipples.splice(0, waterRipples.length - MAX_RIPPLES);
    }
  }

  function spawnIceCrackle(ox, oy, now) {
    if (theme !== 'day') return;
    const sectors = 5 + Math.floor(Math.random() * 3);
    const rawWeights = Array.from({ length: sectors }, () => 0.58 + Math.random() * 1.1);
    const totalW = rawWeights.reduce((a, b) => a + b, 0);
    const startAngle = Math.random() * Math.PI * 2;
    const angles = [];
    let acc = startAngle;
    for (let i = 0; i < sectors; i++) {
      angles.push(acc);
      acc += (rawWeights[i] / totalW) * Math.PI * 2;
    }

    const corePt = {
      x: ox + (Math.random() - 0.5) * 4,
      y: oy + (Math.random() - 0.5) * 4
    };
    const rMidBase = 36 + Math.random() * 16;
    const innerRing = angles.map(ang => {
      const rr = rMidBase * (0.74 + Math.random() * 0.52);
      return { x: ox + Math.cos(ang) * rr, y: oy + Math.sin(ang) * rr };
    });
    const innerMids = [];
    for (let i = 0; i < sectors; i++) {
      const next = (i + 1) % sectors;
      const a0 = angles[i];
      const a1 = next === 0 ? angles[0] + Math.PI * 2 : angles[next];
      const midAng = (a0 + a1) * 0.5 + (Math.random() - 0.5) * 0.14;
      const baseR = (Math.hypot(innerRing[i].x - ox, innerRing[i].y - oy) + Math.hypot(innerRing[next].x - ox, innerRing[next].y - oy)) * 0.5;
      const mr = baseR * (0.88 + Math.random() * 0.22);
      innerMids.push({ x: ox + Math.cos(midAng) * mr, y: oy + Math.sin(midAng) * mr });
    }

    for (let i = 0; i < sectors; i++) {
      const next = (i + 1) % sectors;
      const pts = Math.random() > 0.35
        ? [corePt, innerRing[i], innerMids[i], innerRing[next]]
        : [corePt, innerRing[i], innerRing[next]];
      iceFacets.push(createFacet(pts, now + i * (18 + Math.random() * 16), 4400 + Math.random() * 1800, 5200, false));
    }

    const outerRing = angles.map((ang, i) => {
      const innerR = Math.hypot(innerRing[i].x - ox, innerRing[i].y - oy);
      const rr = innerR + 28 + Math.random() * 32;
      const jitterAng = ang + (Math.random() - 0.5) * 0.14;
      return { x: ox + Math.cos(jitterAng) * rr, y: oy + Math.sin(jitterAng) * rr };
    });
    for (let i = 0; i < sectors; i++) {
      if (Math.random() < 0.2) continue;
      const next = (i + 1) % sectors;
      const pts = [innerRing[i], outerRing[i], outerRing[next], innerRing[next], innerMids[i]];
      iceFacets.push(createFacet(pts, now + 110 + Math.random() * 140, 4600 + Math.random() * 1800, 5200, true));
    }

    if (iceFacets.length > MAX_FACETS) {
      iceFacets.splice(0, iceFacets.length - MAX_FACETS);
    }
  }

  function tracePolygon(ctx, pts, dx, dy) {
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const px = pts[i].x + dx;
      const py = pts[i].y + dy;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function renderIceFacet(f, wake, alpha, light) {
    if (wake > 0.04) {
      tracePolygon(hCtx, f.pts, 0, 0);
      if (light > 0.46) {
        hCtx.fillStyle = `rgba(246, 252, 250, ${(0.07 + (light - 0.46) * 0.44) * wake * alpha})`;
      } else {
        const gR = Math.round(lerp(116, 138, f.tone));
        const gG = Math.round(lerp(158, 174, f.tone));
        const gB = Math.round(lerp(152, 168, f.tone));
        hCtx.fillStyle = `rgba(${gR}, ${gG}, ${gB}, ${(0.05 + (0.46 - light) * 0.22) * wake * alpha})`;
      }
      hCtx.fill();
    }

    tracePolygon(hCtx, f.pts, 1, 1);
    hCtx.strokeStyle = `rgba(248, 253, 251, ${(0.14 + wake * (0.34 + light * 0.2)) * alpha})`;
    hCtx.lineWidth = 0.72 + wake * 0.28;
    hCtx.lineJoin = 'round';
    hCtx.stroke();

    if (f.hasBevel && wake > 0.14 && f.pts.length >= 3) {
      const pA = f.pts[0];
      const pB = f.pts[Math.floor(f.pts.length / 2)];
      hCtx.beginPath();
      hCtx.moveTo(lerp(pA.x, pB.x, 0.22), lerp(pA.y, pB.y, 0.22));
      hCtx.lineTo(lerp(pA.x, pB.x, 0.82), lerp(pA.y, pB.y, 0.82));
      hCtx.strokeStyle = `rgba(255, 255, 255, ${(0.12 + light * 0.28) * wake * alpha})`;
      hCtx.lineWidth = 0.65;
      hCtx.stroke();
    }

    tracePolygon(hCtx, f.pts, 0, 0);
    hCtx.strokeStyle = `rgba(42, 72, 76, ${(0.085 + wake * 0.34) * alpha})`;
    hCtx.lineWidth = 0.6 + wake * 0.24;
    hCtx.lineJoin = 'round';
    hCtx.stroke();
  }

  // =========================================================================
  // NIGHT STATE — Scheme A (青绿共契): First-person implicit Human <-> Robot flow
  // =========================================================================
  const aRobot = { x: 0, y: 0, vx: 0, vy: 0 };
  let aWarmth = 0.65;
  const aNodes = Array.from({ length: 14 }, (_, i) => ({
    rx: 0.44 + (i % 7) * 0.088 + Math.sin(i * 2.3) * 0.025,
    ry: 0.24 + Math.floor(i / 7) * 0.48 + Math.cos(i * 1.7) * 0.06,
    phase: i * 0.85
  }));
  const aPulses = Array.from({ length: 9 }, (_, i) => ({
    lane: i % 7,
    offset: (i * 0.13) % 1,
    dir: i % 2 === 0 ? 1 : -1,
    speed: 0.0022 + (i % 3) * 0.0007
  }));

  function initHero() {
    const r = heroSection.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = Math.max(320, r.width);
    h = Math.max(460, r.height);
    heroCanvas.width = w * dpr;
    heroCanvas.height = h * dpr;
    hCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    buildBaseGlaze();
    aRobot.x = w * 0.74;
    aRobot.y = h * 0.5;
  }

  heroSection.addEventListener('pointermove', e => {
    const r = heroSection.getBoundingClientRect();
    const nx = e.clientX - r.left;
    const ny = e.clientY - r.top;
    const now = performance.now();
    if (!ptr.active) {
      ptr.x = nx;
      ptr.y = ny;
    }
    ptr.vx = nx - ptr.x;
    ptr.vy = ny - ptr.y;
    ptr.x = nx;
    ptr.y = ny;
    ptr.active = true;
    lastMoveTime = now;

    if (theme === 'day') {
      if (lastRippleX === null) {
        spawnWaterRipple(nx, ny, now, false);
        lastRippleX = nx;
        lastRippleY = ny;
      } else if (Math.hypot(nx - lastRippleX, ny - lastRippleY) >= 68) {
        spawnWaterRipple(nx, ny, now, false);
        lastRippleX = nx;
        lastRippleY = ny;
      }
    }
  });

  heroSection.addEventListener('pointerleave', () => {
    ptr.active = false;
    ptr.vx = 0;
    ptr.vy = 0;
    lastRippleX = null;
    lastRippleY = null;
  });

  heroSection.addEventListener('click', e => {
    if (theme !== 'day') return;
    if (e.target.closest('a, button')) return;
    const r = heroSection.getBoundingClientRect();
    const cx = e.clientX - r.left;
    const cy = e.clientY - r.top;
    const now = performance.now();
    spawnWaterRipple(cx, cy, now, true);
    spawnIceCrackle(cx, cy, now);
  });

  function drawDay(t, dt) {
    if (ptr.active && t - lastMoveTime > 420 && t - lastPauseRippleTime > 1100) {
      spawnWaterRipple(ptr.x, ptr.y, t, false);
      lastPauseRippleTime = t;
    }

    waterRipples = waterRipples.filter(rp => t - rp.born < rp.dur);
    iceFacets = iceFacets.filter(f => t - f.born < f.holdMs + f.fadeMs);

    const activeWaves = waterRipples.map(rp => {
      const p = clamp((t - rp.born) / rp.dur, 0, 1);
      const eased = 1 - Math.pow(1 - p, 2.2);
      return {
        x: rp.x,
        y: rp.y,
        r: 8 + rp.maxR * eased,
        fade: (1 - p) * rp.strength
      };
    });

    // 1. Full-canvas hidden Ru ice-crackle base glaze (隐纹)
    for (let i = 0; i < baseFacets.length; i++) {
      const f = baseFacets[i];
      const sideFade = clamp((f.cx / w - 0.02) / 0.42, 0.56, 1);

      let wake = 0;
      if (ptr.active) {
        const dH = Math.hypot(f.cx - ptr.x, f.cy - ptr.y);
        if (dH < 250) {
          wake = Math.max(wake, Math.pow(1 - dH / 250, 1.35) * 0.92);
        }
      }
      for (let j = 0; j < activeWaves.length; j++) {
        const wv = activeWaves[j];
        const dist = Math.hypot(f.cx - wv.x, f.cy - wv.y);
        const band = 1 - Math.abs(dist - wv.r) / 62;
        if (band > 0) {
          wake = Math.max(wake, Math.pow(band, 1.2) * wv.fade * 0.95);
        }
      }

      const waveShimmer = 0.5 + 0.5 * Math.sin(dt * 0.0015 + f.phase + f.cx * 0.007);
      let spec = 0;
      if (ptr.active) {
        const dx = ptr.x - f.cx;
        const dy = ptr.y - f.cy;
        const dist = Math.hypot(dx, dy);
        if (dist < 320 && dist > 1) {
          const align = Math.max(0, (f.nx * dx + f.ny * dy) / dist);
          spec = (1 - dist / 320) * (0.28 + align * 0.72);
        }
      }
      const light = clamp(waveShimmer * 0.55 + spec * 0.7, 0, 1);
      renderIceFacet(f, wake, sideFade, light);
    }

    // 2. Click-nucleated interlocking puzzle shards
    for (let i = 0; i < iceFacets.length; i++) {
      const f = iceFacets[i];
      const age = t - f.born;
      if (age < 0) continue;
      let alpha = 1;
      if (age < 220) alpha = age / 220;
      else if (age > f.holdMs) alpha = 1 - clamp((age - f.holdMs) / f.fadeMs, 0, 1);
      const sideFade = clamp((f.cx / w - 0.04) / 0.42, 0.5, 1);
      const light = clamp(0.5 + 0.5 * Math.sin(dt * 0.0018 + f.phase), 0, 1);
      renderIceFacet(f, 0.88, alpha * sideFade, light);
    }

    // 3. Expanding concentric water-ripple waves (涟漪式水波纹扩散)
    for (let j = 0; j < activeWaves.length; j++) {
      const wv = activeWaves[j];
      hCtx.strokeStyle = `rgba(248, 253, 251, ${wv.fade * 0.46})`;
      hCtx.lineWidth = 1.15;
      hCtx.beginPath();
      hCtx.arc(wv.x, wv.y, wv.r, 0, Math.PI * 2);
      hCtx.stroke();

      if (wv.r > 28) {
        hCtx.strokeStyle = `rgba(116, 158, 152, ${wv.fade * 0.22})`;
        hCtx.lineWidth = 0.8;
        hCtx.beginPath();
        hCtx.arc(wv.x, wv.y, wv.r - 18, 0, Math.PI * 2);
        hCtx.stroke();
      }
    }
  }

  function drawNight(dt) {
    // Faint 1px Jiangnan distant-ridge contour (克制留白)
    hCtx.beginPath();
    for (let x = 0; x <= w; x += 12) {
      const ridge = Math.sin(x * 0.0036 + 0.5) * 44
                  + Math.cos(x * 0.0072 - 1.1) * 18;
      const y = h * 0.86 - ridge * (0.28 + 0.72 * (x / w));
      if (x === 0) hCtx.moveTo(x, y);
      else hCtx.lineTo(x, y);
    }
    hCtx.strokeStyle = 'rgba(169, 192, 188, 0.14)';
    hCtx.lineWidth = 1;
    hCtx.stroke();

    // Pointer velocity -> implicit emotional warmth (fast = crisp celadon, calm/still = warm mineral gold)
    const instSpeed = ptr.active ? Math.hypot(ptr.vx, ptr.vy) : 0;
    ptr.vx *= 0.75;
    ptr.vy *= 0.75;
    ptr.smoothSpd = lerp(ptr.smoothSpd, instSpeed, 0.08);
    const speedNorm = clamp(ptr.smoothSpd / 22, 0, 1);
    const targetWarmth = ptr.active ? 1 - speedNorm * 0.92 : 0.45;
    aWarmth = lerp(aWarmth, targetWarmth, 0.045);

    const anchorX = w * 0.74;
    const anchorY = h * 0.50;

    // Implicit Physical HRI compliance: when human approaches, robot gently yields a few pixels
    let targetRX = anchorX;
    let targetRY = anchorY;
    if (ptr.active) {
      const dx = anchorX - ptr.x;
      const dy = anchorY - ptr.y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const comfortR = 230;
      if (dist < comfortR) {
        const yieldAmt = (1 - dist / comfortR) * 26 * (0.55 + aWarmth * 0.45);
        targetRX += (dx / dist) * yieldAmt;
        targetRY += (dy / dist) * yieldAmt;
      } else {
        targetRX -= (dx / dist) * 8;
        targetRY -= (dy / dist) * 6;
      }
    }
    const springK = lerp(0.11, 0.045, aWarmth);
    const damp = lerp(0.68, 0.84, aWarmth);
    aRobot.vx = (aRobot.vx + (targetRX - aRobot.x) * springK) * damp;
    aRobot.vy = (aRobot.vy + (targetRY - aRobot.y) * springK) * damp;
    aRobot.x += aRobot.vx;
    aRobot.y += aRobot.vy;

    // Cool celadon (#7DB3B0) <-> warm burnished mineral gold (#C9A461)
    const rC = Math.round(lerp(125, 201, aWarmth));
    const gC = Math.round(lerp(179, 164, aWarmth));
    const bC = Math.round(lerp(176, 97, aWarmth));
    const flowRGB = `${rC}, ${gC}, ${bC}`;

    // Quiet constellation-like CPS horizon nodes
    const pts = aNodes.map(n => ({
      x: n.rx * w + Math.sin(dt * 0.00045 + n.phase) * 5,
      y: n.ry * h + Math.cos(dt * 0.0005 + n.phase) * 4
    }));
    pts.forEach(pt => {
      const dRobot = Math.hypot(pt.x - aRobot.x, pt.y - aRobot.y);
      const dHuman = ptr.active ? Math.hypot(pt.x - ptr.x, pt.y - ptr.y) : 999;
      const wake = clamp(1 - Math.min(dRobot, dHuman) / 260, 0, 1);
      if (wake > 0.08) {
        hCtx.strokeStyle = `rgba(${flowRGB}, ${wake * 0.14})`;
        hCtx.lineWidth = 0.75;
        hCtx.beginPath();
        hCtx.moveTo(pt.x, pt.y);
        hCtx.lineTo(dHuman < dRobot ? ptr.x : aRobot.x, dHuman < dRobot ? ptr.y : aRobot.y);
        hCtx.stroke();
      }
      hCtx.fillStyle = `rgba(169, 192, 188, ${0.18 + wake * 0.45})`;
      hCtx.beginPath();
      hCtx.arc(pt.x, pt.y, 1.5 + wake * 1.4, 0, Math.PI * 2);
      hCtx.fill();
    });

    // Subtle ambient aura behind Robot equilibrium
    const auraR = 96 + Math.sin(dt * 0.0012) * 8 + aWarmth * 24;
    const aura = hCtx.createRadialGradient(aRobot.x, aRobot.y, 4, aRobot.x, aRobot.y, auraR);
    aura.addColorStop(0, `rgba(${flowRGB}, ${0.11 + aWarmth * 0.07})`);
    aura.addColorStop(1, `rgba(${flowRGB}, 0)`);
    hCtx.fillStyle = aura;
    hCtx.beginPath();
    hCtx.arc(aRobot.x, aRobot.y, auraR, 0, Math.PI * 2);
    hCtx.fill();

    // Shared information flow between first-person Human (pointer) and Robot core
    const hX = ptr.active ? ptr.x : aRobot.x - 165 * Math.cos(dt * 0.00035);
    const hY = ptr.active ? ptr.y : aRobot.y + 42 * Math.sin(dt * 0.0005);
    const flowStrength = ptr.active ? 1 : 0.42;

    const dx = aRobot.x - hX;
    const dy = aRobot.y - hY;
    const dist = Math.max(20, Math.hypot(dx, dy));
    const nx = -dy / dist;
    const ny = dx / dist;
    const spreadFactor = lerp(10, 42, aWarmth) * clamp(dist / 260, 0.35, 1.25);

    const lanes = 7;
    const laneCurves = [];
    for (let i = 0; i < lanes; i++) {
      const offsetIdx = i - (lanes - 1) / 2;
      const sway = Math.sin(dt * 0.0011 + i * 0.9) * (3 + aWarmth * 6);
      const cpOffset = offsetIdx * spreadFactor + sway;
      const cpx = (hX + aRobot.x) * 0.5 + nx * cpOffset;
      const cpy = (hY + aRobot.y) * 0.5 + ny * cpOffset;
      laneCurves.push({ x0: hX, y0: hY, cx: cpx, cy: cpy, x1: aRobot.x, y1: aRobot.y });

      const isCenter = i === 3;
      hCtx.strokeStyle = `rgba(${flowRGB}, ${(isCenter ? 0.52 : 0.24 - Math.abs(offsetIdx) * 0.035) * flowStrength})`;
      hCtx.lineWidth = isCenter ? 1.25 : 0.85;
      hCtx.beginPath();
      hCtx.moveTo(hX, hY);
      hCtx.quadraticCurveTo(cpx, cpy, aRobot.x, aRobot.y);
      hCtx.stroke();
    }

    // Bidirectional luminous pulses (Human <-> Robot sensing & empathetic response)
    aPulses.forEach(p => {
      if (!reducedMotion) {
        p.offset = (p.offset + p.speed * lerp(1.5, 0.85, aWarmth)) % 1;
      }
      const u = p.dir === 1 ? p.offset : 1 - p.offset;
      const c = laneCurves[p.lane];
      const mu = 1 - u;
      const px = mu * mu * c.x0 + 2 * mu * u * c.cx + u * u * c.x1;
      const py = mu * mu * c.y0 + 2 * mu * u * c.cy + u * u * c.y1;
      const edgeFade = Math.sin(u * Math.PI);
      hCtx.fillStyle = p.dir === 1
        ? `rgba(242, 243, 238, ${edgeFade * 0.72 * flowStrength})`
        : `rgba(${flowRGB}, ${edgeFade * 0.9 * flowStrength})`;
      hCtx.beginPath();
      hCtx.arc(px, py, p.dir === 1 ? 1.7 : 2.1, 0, Math.PI * 2);
      hCtx.fill();
    });

    // Subtle first-person Human presence ring
    if (ptr.active) {
      hCtx.strokeStyle = `rgba(242, 243, 238, ${0.32 + aWarmth * 0.16})`;
      hCtx.lineWidth = 1;
      hCtx.beginPath();
      hCtx.arc(ptr.x, ptr.y, 11 + aWarmth * 6, 0, Math.PI * 2);
      hCtx.stroke();
      hCtx.fillStyle = 'rgba(242, 243, 238, 0.88)';
      hCtx.beginPath();
      hCtx.arc(ptr.x, ptr.y, 2.2, 0, Math.PI * 2);
      hCtx.fill();
    }

    // Austere Robot cyber-physical presence (hair-thin rings + 3 calm sensor points + core)
    const rInner = 34 + Math.sin(dt * 0.0014) * 2.5;
    const rOuter = 68 + aWarmth * 10;
    const rotBase = dt * 0.00022;

    hCtx.strokeStyle = `rgba(${flowRGB}, 0.42)`;
    hCtx.lineWidth = 1;
    hCtx.beginPath();
    hCtx.arc(aRobot.x, aRobot.y, rInner, 0, Math.PI * 2);
    hCtx.stroke();

    hCtx.strokeStyle = 'rgba(169, 192, 188, 0.24)';
    hCtx.lineWidth = 0.9;
    hCtx.beginPath();
    hCtx.arc(aRobot.x, aRobot.y, rOuter, rotBase, rotBase + Math.PI * 1.15);
    hCtx.stroke();
    hCtx.beginPath();
    hCtx.arc(aRobot.x, aRobot.y, rOuter, rotBase + Math.PI * 1.32, rotBase + Math.PI * 1.9);
    hCtx.stroke();

    for (let k = 0; k < 3; k++) {
      const ang = rotBase * 1.4 + k * (Math.PI * 2 / 3);
      hCtx.fillStyle = k === 0 ? `rgba(${flowRGB}, 0.9)` : 'rgba(169, 192, 188, 0.55)';
      hCtx.beginPath();
      hCtx.arc(aRobot.x + Math.cos(ang) * rOuter, aRobot.y + Math.sin(ang) * rOuter, 2, 0, Math.PI * 2);
      hCtx.fill();
    }

    hCtx.fillStyle = `rgb(${flowRGB})`;
    hCtx.beginPath();
    hCtx.arc(aRobot.x, aRobot.y, 4.2, 0, Math.PI * 2);
    hCtx.fill();
  }

  function frame(t) {
    const dt = reducedMotion ? 0 : t;
    hCtx.clearRect(0, 0, w, h);
    if (theme === 'day') drawDay(t, dt);
    else drawNight(dt);
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', initHero);
  initHero();

  if (!reducedMotion) {
    setTimeout(() => {
      if (theme === 'day') {
        spawnWaterRipple(w * 0.72, h * 0.5, performance.now(), true);
      }
    }, 360);
  }

  requestAnimationFrame(frame);
})();

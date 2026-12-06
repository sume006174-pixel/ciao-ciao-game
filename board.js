/* ==========================================================================
   BoardView - Rich Jungle, Swaying Suspension Bridge, Goal Staircase & Pawns
   ========================================================================== */

const PLAYER_PALETTE = {
  red:    { main: '#ef4444', light: '#ff8a8a', dark: '#8f131b', label: '赤' },
  blue:   { main: '#3b82f6', light: '#93c5fd', dark: '#153e8a', label: '青' },
  yellow: { main: '#f59e0b', light: '#fde047', dark: '#8a5200', label: '黄' },
  green:  { main: '#22c55e', light: '#86efac', dark: '#0f612e', label: '緑' }
};

const GOAL_CIRCLED = ['', '①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧'];

// Coordinates on 390 x 450 viewBox
const BRIDGE_POINTS = [
  { pos: 0, x: 38,  y: 292, angle: -4,  isStart: true }, // Start cliff
  { pos: 1, x: 84,  y: 300, angle: -8  },
  { pos: 2, x: 120, y: 292, angle: -14 },
  { pos: 3, x: 156, y: 280, angle: -19 },
  { pos: 4, x: 192, y: 265, angle: -22 },
  { pos: 5, x: 228, y: 247, angle: -24 },
  { pos: 6, x: 264, y: 227, angle: -26 },
  { pos: 7, x: 300, y: 205, angle: -27 },
  { pos: 8, x: 336, y: 181, angle: -28 }
];

// Goal staircase ①〜⑧ ascending stone tablets at the top cliff
const GOAL_POINTS = {
  1: { x: 94,  y: 100 },
  2: { x: 158, y: 100 },
  3: { x: 222, y: 100 },
  4: { x: 286, y: 100 },
  5: { x: 94,  y: 50  },
  6: { x: 158, y: 50  },
  7: { x: 222, y: 50  },
  8: { x: 286, y: 50  }
};

const MULTI_OFFSETS = [
  [{ dx: 0, dy: 0 }],
  [{ dx: -9, dy: -4 }, { dx: 9, dy: 4 }],
  [{ dx: -10, dy: -6 }, { dx: 10, dy: -4 }, { dx: 0, dy: 9 }],
  [{ dx: -10, dy: -7 }, { dx: 10, dy: -7 }, { dx: -10, dy: 8 }, { dx: 10, dy: 8 }]
];

class BoardView {
  constructor(svgEl, cupOverlayEl, cupVisualEl, cupCaptionEl, stampLayerEl) {
    this.svg = svgEl;
    this.cupOverlay = cupOverlayEl;
    this.cupVisual = cupVisualEl;
    this.cupCaption = cupCaptionEl;
    this.stampLayer = stampLayerEl;
    this._initialized = false;
    this._initScene();
  }

  _svgNS(tag, attrs = {}) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  }

  _initScene() {
    if (this._initialized) return;
    this._initialized = true;

    this.svg.innerHTML = `
      <defs>
        <linearGradient id="gCanopy" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0d351e"/>
          <stop offset="52%" stop-color="#144b2c"/>
          <stop offset="100%" stop-color="#0b3146"/>
        </linearGradient>
        <linearGradient id="gSwamp" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0c4c6b"/>
          <stop offset="55%" stop-color="#093654"/>
          <stop offset="100%" stop-color="#051c2e"/>
        </linearGradient>
        <linearGradient id="gCliff" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#4e5d4a"/>
          <stop offset="45%" stop-color="#354033"/>
          <stop offset="100%" stop-color="#1d261e"/>
        </linearGradient>
        <linearGradient id="gStone" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#9db09a"/>
          <stop offset="100%" stop-color="#586957"/>
        </linearGradient>
        <linearGradient id="gStoneGold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#f7da7c"/>
          <stop offset="100%" stop-color="#b78223"/>
        </linearGradient>
        <linearGradient id="gPlank" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#d89b56"/>
          <stop offset="55%" stop-color="#a86428"/>
          <stop offset="100%" stop-color="#763f13"/>
        </linearGradient>
        <radialGradient id="gSunbeam" cx="50%" cy="18%" r="55%">
          <stop offset="0%" stop-color="#fff0a6" stop-opacity="0.22"/>
          <stop offset="100%" stop-color="#fff0a6" stop-opacity="0"/>
        </radialGradient>
        <filter id="pawnShadow" x="-40%" y="-40%" width="180%" height="180%">
          <feDropShadow dx="0" dy="3" stdDeviation="2" flood-color="#000" flood-opacity="0.55"/>
        </filter>
      </defs>

      <!-- Background jungle canyon -->
      <rect width="390" height="450" fill="url(#gCanopy)"/>
      <rect width="390" height="450" fill="url(#gSunbeam)"/>

      <!-- Distant jungle foliage silhouette -->
      <path d="M0 165 Q50 135 95 162 Q150 132 210 158 Q280 128 340 156 Q370 140 390 155 L390 250 L0 250 Z" fill="#0d3b22" opacity="0.65"/>

      <!-- Deep blue canyon swamp & abyss -->
      <path d="M0 245 Q110 225 220 252 Q315 272 390 240 L390 450 L0 450 Z" fill="url(#gSwamp)"/>
      <!-- Waterfall streak on far canyon wall -->
      <path d="M126 155 Q132 215 128 282" stroke="#7dd3fc" stroke-width="6" stroke-linecap="round" opacity="0.25"/>
      <path d="M134 162 Q138 215 135 280" stroke="#e0f2fe" stroke-width="2.5" stroke-linecap="round" opacity="0.28"/>

      <!-- Swamp water details: glowing ripples & lily pads -->
      <g class="swamp-decor" opacity="0.9">
        <ellipse cx="218" cy="382" rx="124" ry="30" fill="#126891" opacity="0.45"/>
        <ellipse cx="218" cy="382" rx="76" ry="16" fill="none" stroke="#67d4ff" stroke-width="1.6" opacity="0.48" class="water-ripple-ring"/>
        <ellipse cx="295" cy="340" rx="54" ry="12" fill="none" stroke="#7dd3fc" stroke-width="1.3" opacity="0.35"/>
        <!-- Lily pads -->
        <g transform="translate(105 398)">
          <path d="M0,0 m-18,0 a18,8 0 1,0 36,0 a18,8 0 1,0 -36,0 L0,0 Z" fill="#1e7c44" stroke="#0d4a26" stroke-width="1.2"/>
          <path d="M2,0 L16,-3 L15,3 Z" fill="#093654"/>
          <circle cx="-4" cy="-2" r="3.5" fill="#f9a8d4"/>
        </g>
        <g transform="translate(332 406)">
          <ellipse cx="0" cy="0" rx="22" ry="9" fill="#196b3a" stroke="#0b3b1e" stroke-width="1.2"/>
          <path d="M0,0 L-19,-4 L-18,4 Z" fill="#093654"/>
        </g>
        <!-- Sneaky swamp eyes -->
        <g transform="translate(274 416)" opacity="0.65">
          <ellipse cx="0" cy="3" rx="18" ry="4" fill="#134e2a"/>
          <circle cx="-5" cy="0" r="2.2" fill="#fde047"/>
          <circle cx="5" cy="0" r="2.2" fill="#fde047"/>
          <circle cx="-5" cy="0" r="1" fill="#111"/>
          <circle cx="5" cy="0" r="1" fill="#111"/>
        </g>
        <text x="218" y="436" text-anchor="middle" fill="#7dd3fc" font-size="10" font-weight="800" opacity="0.52" letter-spacing="2">〜 チャオチャオの谷底 〜</text>
      </g>

      <!-- Top Goal Cliff Plateau -->
      <g id="goal-cliff-group">
        <path d="M22 132 Q25 18 70 14 L322 14 Q368 18 372 132 L352 152 Q195 162 40 148 Z" fill="url(#gCliff)" stroke="#1e2d1f" stroke-width="2.5"/>
        <!-- Moss top trim -->
        <path d="M36 22 Q195 4 354 22 Q340 34 195 28 Q54 34 36 22 Z" fill="#237a42" opacity="0.88"/>
        <text x="195" y="24" text-anchor="middle" fill="#ffe699" font-size="10.5" font-weight="900" letter-spacing="1.6">👑 ゴール階段（3個ゴールで即優勝！）</text>
        <!-- Goal staircase stone slots ①〜⑧ -->
        <g id="goal-slots-layer"></g>
      </g>

      <!-- Left Start Cliff Bank -->
      <g id="start-cliff-group">
        <path d="M-6 266 Q45 256 68 278 L72 345 Q38 368 -6 378 Z" fill="url(#gCliff)" stroke="#1a261b" stroke-width="2.2"/>
        <path d="M-4 270 Q35 262 64 278 Q42 292 -4 288 Z" fill="#2b8c4c"/>
        <rect x="11" y="317" width="46" height="16" rx="5" fill="#4f2a0e" stroke="#e2ad66" stroke-width="1.2"/>
        <text x="34" y="329" text-anchor="middle" fill="#ffebae" font-size="9" font-weight="900">START</text>
      </g>

      <!-- Right Bridge Landing Cliff (connects Plank 8 to Goal) -->
      <g id="right-cliff-group">
        <path d="M342 152 L396 142 L396 238 Q364 234 346 206 Z" fill="url(#gCliff)" stroke="#1a261b" stroke-width="2.2"/>
        <path d="M344 156 L396 146 L396 168 Q368 172 346 164 Z" fill="#2b8c4c"/>
        <!-- Arrow into Goal -->
        <path d="M352 158 Q348 134 328 118" fill="none" stroke="#ffd866" stroke-width="2.5" stroke-dasharray="4 3" stroke-linecap="round"/>
        <polygon points="323,114 333,115 328,124" fill="#ffd866"/>
      </g>

      <!-- Swaying Wooden Suspension Bridge + Bridge Pawns -->
      <g id="bridge-sway-layer" class="bridge-sway-group">
        <g id="bridge-ropes-back"></g>
        <g id="bridge-planks-layer"></g>
        <g id="bridge-ropes-front"></g>
        <g id="bridge-pawns-layer"></g>
      </g>

      <!-- Goal Pawns Layer (stays steady on the stone cliff) -->
      <g id="goal-pawns-layer"></g>

      <!-- Dynamic FX Layer (Falling pawn, "チャオチャオ〜！" bubble, water splash) -->
      <g id="fx-layer"></g>

      <!-- Foreground jungle framing ferns -->
      <g pointer-events="none" opacity="0.88">
        <path d="M-10 40 Q32 8 68 24 Q35 55 -10 72 Z" fill="#165e32"/>
        <path d="M400 32 Q355 4 324 26 Q358 55 400 68 Z" fill="#14522b"/>
        <path d="M-8 420 Q42 385 82 418 Q38 446 -8 456 Z" fill="#0f4725"/>
        <path d="M398 424 Q352 388 318 422 Q358 448 398 456 Z" fill="#0f4725"/>
      </g>
    `;

    this._buildGoalSlots();
    this._buildBridgeGeometry();
  }

  _buildGoalSlots() {
    const layer = this.svg.querySelector('#goal-slots-layer');
    layer.innerHTML = '';
    for (let n = 1; n <= 8; n++) {
      const pt = GOAL_POINTS[n];
      const g = this._svgNS('g', {
        id: `goal-slot-${n}`,
        transform: `translate(${pt.x}, ${pt.y})`
      });
      g.innerHTML = `
        <rect x="-25" y="-17" width="50" height="34" rx="8" fill="url(#gStone)" stroke="#243325" stroke-width="2" class="goal-stone-rect"/>
        <rect x="-21" y="-13" width="42" height="26" rx="5" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
        <text x="0" y="6" text-anchor="middle" fill="#eef7ea" font-size="16" font-weight="900" opacity="0.9">${GOAL_CIRCLED[n]}</text>
      `;
      layer.appendChild(g);
    }
  }

  _buildBridgeGeometry() {
    const backRopes = this.svg.querySelector('#bridge-ropes-back');
    const planksLayer = this.svg.querySelector('#bridge-planks-layer');
    const frontRopes = this.svg.querySelector('#bridge-ropes-front');

    // Compute smooth rope curve through Start (0) to Right Landing
    const pathPts = BRIDGE_POINTS.map((p) => `${p.x},${p.y}`).join(' ');
    const topHandrail = BRIDGE_POINTS.map((p) => `${p.x},${p.y - 28}`).join(' ');
    const lowRail = BRIDGE_POINTS.map((p) => `${p.x},${p.y + 16}`).join(' ');

    // Back guide rope & vertical rope posts
    backRopes.innerHTML = `
      <polyline points="${topHandrail}" fill="none" stroke="#7d4f20" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
      <polyline points="${pathPts}" fill="none" stroke="#5b3413" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" opacity="0.65"/>
      <!-- Anchor posts -->
      <rect x="52" y="256" width="8" height="36" rx="3" fill="#6b3b15" stroke="#2c1504" stroke-width="1.5"/>
      <rect x="348" y="144" width="8" height="38" rx="3" fill="#6b3b15" stroke="#2c1504" stroke-width="1.5"/>
    `;

    // Vertical suspension cords
    BRIDGE_POINTS.slice(1).forEach((p) => {
      const cord = this._svgNS('line', {
        x1: p.x, y1: p.y - 28,
        x2: p.x, y2: p.y - 10,
        stroke: '#9b6b33',
        'stroke-width': '1.6',
        opacity: '0.8'
      });
      backRopes.appendChild(cord);
    });

    // Wooden Planks 1..8
    planksLayer.innerHTML = '';
    BRIDGE_POINTS.forEach((p) => {
      if (p.isStart) {
        // Start waiting pad circle
        const pad = this._svgNS('ellipse', {
          cx: p.x, cy: p.y + 4, rx: 22, ry: 12,
          fill: '#3d2814', stroke: '#d79a58', 'stroke-width': '1.6', opacity: '0.88'
        });
        planksLayer.appendChild(pad);
        return;
      }

      const g = this._svgNS('g', {
        transform: `translate(${p.x}, ${p.y}) rotate(${p.angle})`,
        id: `bridge-plank-${p.pos}`
      });
      g.innerHTML = `
        <!-- Plank depth shadow -->
        <rect x="-15" y="-12" width="30" height="34" rx="5" fill="#2e1606" transform="translate(0, 4)"/>
        <!-- Wooden slat -->
        <rect x="-15" y="-14" width="30" height="32" rx="5" fill="url(#gPlank)" stroke="#472309" stroke-width="1.8"/>
        <!-- Wood grain lines -->
        <line x1="-10" y1="-9" x2="10" y2="-9" stroke="#f0be82" stroke-width="1" opacity="0.35"/>
        <line x1="-11" y1="12" x2="11" y2="12" stroke="#592c0c" stroke-width="1" opacity="0.45"/>
        <!-- Nail dots -->
        <circle cx="-10" cy="-9" r="1.4" fill="#3a1c07"/>
        <circle cx="10" cy="-9" r="1.4" fill="#3a1c07"/>
        <circle cx="-10" cy="13" r="1.4" fill="#3a1c07"/>
        <circle cx="10" cy="13" r="1.4" fill="#3a1c07"/>
        <!-- Step number -->
        <text x="0" y="7" text-anchor="middle" fill="#fff3d1" font-size="13" font-weight="900" opacity="0.92">${p.pos}</text>
      `;
      planksLayer.appendChild(g);
    });

    // Lower front support rope
    frontRopes.innerHTML = `
      <polyline points="${lowRail}" fill="none" stroke="#c8924f" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" opacity="0.82"/>
    `;
  }

  // Reusable 3D wooden explorer pawn SVG markup
  _pawnMarkup(colorKey, scale = 1, shocked = false, highlight = false) {
    const pal = PLAYER_PALETTE[colorKey] || PLAYER_PALETTE.red;
    const eyes = shocked
      ? `<circle cx="-3.5" cy="-14" r="2.2" fill="#fff"/><circle cx="3.5" cy="-14" r="2.2" fill="#fff"/>
         <circle cx="-3.5" cy="-14" r="0.9" fill="#111"/><circle cx="3.5" cy="-14" r="0.9" fill="#111"/>
         <ellipse cx="0" cy="-10" rx="2.2" ry="2.6" fill="#2b0a0a"/>`
      : `<circle cx="-3.2" cy="-14" r="1.7" fill="#fff"/><circle cx="3.2" cy="-14" r="1.7" fill="#fff"/>
         <circle cx="-2.9" cy="-14" r="0.9" fill="#111"/><circle cx="3.5" cy="-14" r="0.9" fill="#111"/>`;

    const aura = highlight
      ? `<ellipse cx="0" cy="6" rx="14" ry="5.5" fill="none" stroke="#ffe169" stroke-width="2.4" opacity="0.95"/>`
      : '';

    return `
      <g transform="scale(${scale})" filter="url(#pawnShadow)">
        ${aura}
        <!-- Base shadow -->
        <ellipse cx="0" cy="6" rx="10" ry="3.8" fill="rgba(0,0,0,0.42)"/>
        <!-- Tapered wooden body -->
        <path d="M-9.5 5.5 C-8.5 -4 -5.5 -9 0 -9 C5.5 -9 8.5 -4 9.5 5.5 Z" fill="${pal.main}" stroke="${pal.dark}" stroke-width="1.6"/>
        <!-- 3D specular highlight on body -->
        <path d="M-5.5 3.5 C-5 -2.5 -3.5 -6.5 -1 -7.2" fill="none" stroke="${pal.light}" stroke-width="2" stroke-linecap="round" opacity="0.72"/>
        <!-- Collar ring -->
        <ellipse cx="0" cy="-8.2" rx="6.2" ry="2.2" fill="${pal.dark}" opacity="0.55"/>
        <!-- Head -->
        <circle cx="0" cy="-14.5" r="7.6" fill="${pal.main}" stroke="${pal.dark}" stroke-width="1.6"/>
        <circle cx="-2.4" cy="-16.8" r="2.3" fill="${pal.light}" opacity="0.55"/>
        ${eyes}
        <!-- Explorer pith helmet -->
        <ellipse cx="0" cy="-20.2" rx="11.2" ry="3.2" fill="#e9c47b" stroke="#6f4a17" stroke-width="1.4"/>
        <path d="M-6.8 -20.5 C-6.2 -28.2 6.2 -28.2 6.8 -20.5 Z" fill="#f7dfa8" stroke="#6f4a17" stroke-width="1.4"/>
        <path d="M-6.5 -21.2 Q0 -19.5 6.5 -21.2" fill="none" stroke="${pal.main}" stroke-width="1.8"/>
      </g>
    `;
  }

  // Render full board state (all bridge pawns + all goal staircase pawns)
  renderState(gameState, opts = {}) {
    if (!gameState || !gameState.players) return;
    const { hidePlayerBridgeId = null, hideGoalSlot = null } = opts;

    // 1. Update Goal Slot highlights & Goal Pawns
    const goalPawnsLayer = this.svg.querySelector('#goal-pawns-layer');
    goalPawnsLayer.innerHTML = '';

    const occupiedSlots = {};
    gameState.players.forEach((p) => {
      (p.goals || []).forEach((slotNum) => {
        occupiedSlots[slotNum] = p;
      });
    });

    for (let n = 1; n <= 8; n++) {
      const slotEl = this.svg.querySelector(`#goal-slot-${n} .goal-stone-rect`);
      const owner = occupiedSlots[n];
      if (slotEl) {
        slotEl.setAttribute('fill', owner ? 'url(#gStoneGold)' : 'url(#gStone)');
      }
      if (owner && hideGoalSlot !== n) {
        const pt = GOAL_POINTS[n];
        const g = this._svgNS('g', {
          class: 'pawn-group',
          transform: `translate(${pt.x}, ${pt.y + 5})`
        });
        g.innerHTML = this._pawnMarkup(owner.color, 0.78, false, false);
        goalPawnsLayer.appendChild(g);
      }
    }

    // 2. Render Bridge Pawns (positions 0..8)
    const bridgePawnsLayer = this.svg.querySelector('#bridge-pawns-layer');
    bridgePawnsLayer.innerHTML = '';

    // Group active bridge pawns by position so multiple pawns never overlap invisibly
    const byPos = {};
    gameState.players.forEach((p) => {
      if (p.bridgePos === null || p.bridgePos === undefined) return;
      if (p.id === hidePlayerBridgeId) return;
      const pos = Math.max(0, Math.min(8, p.bridgePos));
      if (!byPos[pos]) byPos[pos] = [];
      byPos[pos].push(p);
    });

    const activePlayerId = gameState.players[gameState.turnIndex]?.id;

    Object.entries(byPos).forEach(([posStr, list]) => {
      const pos = Number(posStr);
      const basePt = BRIDGE_POINTS[pos];
      const offsets = MULTI_OFFSETS[Math.min(list.length, 4) - 1];
      list.forEach((p, idx) => {
        const off = offsets[idx] || { dx: 0, dy: 0 };
        const x = basePt.x + off.dx;
        const y = basePt.y + off.dy - 2;
        const isCurrent = p.id === activePlayerId && gameState.phase !== 'GAME_OVER';
        const g = this._svgNS('g', {
          class: 'pawn-group',
          'data-pawn-id': p.id,
          transform: `translate(${x}, ${y})`
        });
        g.innerHTML = this._pawnMarkup(p.color, 0.96, false, isCurrent);
        bridgePawnsLayer.appendChild(g);
      });
    });
  }

  // Animated step-by-step hop along planks (トコトコ移動)
  async animateAdvance(player, fromPos, steps, reachedGoalSlot, audio) {
    const fxLayer = this.svg.querySelector('#fx-layer');
    const g = this._svgNS('g', { class: 'fx-moving-pawn' });
    g.innerHTML = this._pawnMarkup(player.color, 1.02, false, true);
    fxLayer.appendChild(g);

    const startPos = Math.max(0, fromPos);
    const targetEnd = reachedGoalSlot ? 9 : Math.min(8, startPos + steps);

    const getCoord = (pos) => {
      if (pos >= 9 && reachedGoalSlot && GOAL_POINTS[reachedGoalSlot]) {
        const gp = GOAL_POINTS[reachedGoalSlot];
        return { x: gp.x, y: gp.y + 5 };
      }
      const bp = BRIDGE_POINTS[Math.max(0, Math.min(8, pos))];
      return { x: bp.x, y: bp.y - 2 };
    };

    let curr = getCoord(startPos);
    g.setAttribute('transform', `translate(${curr.x}, ${curr.y})`);

    for (let p = startPos + 1; p <= targetEnd; p++) {
      const next = getCoord(p);
      if (audio) audio.playStep(p - startPos - 1);
      await this._tween(220, (t) => {
        const ease = 1 - Math.pow(1 - t, 2);
        const x = curr.x + (next.x - curr.x) * ease;
        const arc = Math.sin(Math.PI * t) * 20;
        const y = curr.y + (next.y - curr.y) * ease - arc;
        g.setAttribute('transform', `translate(${x.toFixed(1)}, ${y.toFixed(1)})`);
      });
      curr = next;
    }

    if (reachedGoalSlot) {
      if (audio) audio.playGoal();
      // Sparkle burst on goal stone
      const burst = this._svgNS('g', { transform: `translate(${curr.x}, ${curr.y - 10})` });
      burst.innerHTML = `
        <circle cx="0" cy="0" r="24" fill="none" stroke="#ffe169" stroke-width="3" opacity="0.9"/>
        <text x="0" y="-22" text-anchor="middle" fill="#ffe169" font-size="13" font-weight="900">GOAL ${GOAL_CIRCLED[reachedGoalSlot]}!</text>
      `;
      fxLayer.appendChild(burst);
      await this._sleep(480);
      burst.remove();
    }

    g.remove();
  }

  // Spinning chasm fall with "チャオチャオ〜！" speech bubble & blue swamp water splash
  async animateFall(player, origin, audio) {
    const fxLayer = this.svg.querySelector('#fx-layer');
    let startPt;
    if (origin && origin.type === 'goal' && GOAL_POINTS[origin.slot]) {
      startPt = { x: GOAL_POINTS[origin.slot].x, y: GOAL_POINTS[origin.slot].y + 5 };
    } else {
      const bp = BRIDGE_POINTS[Math.max(0, Math.min(8, origin?.pos ?? 4))];
      startPt = { x: bp.x, y: bp.y - 2 };
    }

    const landingX = Math.max(95, Math.min(315, startPt.x + (startPt.x < 195 ? 45 : -25)));
    const landingY = 382;

    if (audio) audio.playFallSplash();

    // Comic speech bubble "チャオチャオ〜！"
    const bubbleX = Math.max(76, Math.min(314, startPt.x));
    const bubbleY = Math.max(58, startPt.y - 46);
    const bubble = this._svgNS('g', { transform: `translate(${bubbleX}, ${bubbleY})` });
    bubble.innerHTML = `
      <rect x="-66" y="-20" width="132" height="32" rx="16" fill="#fffdf5" stroke="#ef4444" stroke-width="2.5"/>
      <polygon points="-6,12 6,12 0,21" fill="#fffdf5" stroke="#ef4444" stroke-width="2"/>
      <text x="0" y="1" text-anchor="middle" fill="#b91c1c" font-size="13.5" font-weight="900">チャオチャオ〜！</text>
    `;
    fxLayer.appendChild(bubble);

    // Falling spinning pawn
    const fallingPawn = this._svgNS('g');
    fallingPawn.innerHTML = this._pawnMarkup(player.color, 1.0, true, false);
    fxLayer.appendChild(fallingPawn);

    await this._tween(650, (t) => {
      const x = startPt.x + (landingX - startPt.x) * t;
      // Small upward pop then gravity plunge
      const y = startPt.y - 28 * Math.sin(Math.PI * Math.min(t * 2.2, 1)) * (1 - t) + (landingY - startPt.y) * (t * t);
      const rot = t * 620;
      const sc = 1 - t * 0.25;
      fallingPawn.setAttribute('transform', `translate(${x.toFixed(1)}, ${y.toFixed(1)}) rotate(${rot.toFixed(1)}) scale(${sc.toFixed(2)})`);
    });

    fallingPawn.remove();

    // Water splash droplets & expanding cyan ripples
    const splash = this._svgNS('g', { transform: `translate(${landingX}, ${landingY})` });
    splash.innerHTML = `
      <ellipse id="sp-r1" cx="0" cy="0" rx="10" ry="4" fill="none" stroke="#bae6fd" stroke-width="3"/>
      <ellipse id="sp-r2" cx="0" cy="0" rx="5" ry="2" fill="none" stroke="#ffffff" stroke-width="2.2"/>
      <g id="sp-drops">
        <circle cx="-18" cy="-14" r="4.5" fill="#7dd3fc"/>
        <circle cx="-8" cy="-24" r="5" fill="#e0f2fe"/>
        <circle cx="8" cy="-22" r="4.5" fill="#7dd3fc"/>
        <circle cx="20" cy="-12" r="4" fill="#bae6fd"/>
        <circle cx="0" cy="-30" r="3.5" fill="#ffffff"/>
      </g>
    `;
    fxLayer.appendChild(splash);

    const r1 = splash.querySelector('#sp-r1');
    const r2 = splash.querySelector('#sp-r2');
    const drops = splash.querySelector('#sp-drops');

    await this._tween(560, (t) => {
      r1.setAttribute('rx', (12 + t * 54).toFixed(1));
      r1.setAttribute('ry', (4 + t * 16).toFixed(1));
      r1.setAttribute('opacity', (1 - t).toFixed(2));
      r2.setAttribute('rx', (6 + t * 34).toFixed(1));
      r2.setAttribute('ry', (2 + t * 10).toFixed(1));
      r2.setAttribute('opacity', Math.max(0, 0.9 - t * 1.1).toFixed(2));
      const dropY = -Math.sin(Math.PI * t) * 18 + t * t * 12;
      const dropScale = 0.6 + t * 0.9;
      drops.setAttribute('transform', `translate(0, ${dropY.toFixed(1)}) scale(${dropScale.toFixed(2)})`);
      drops.setAttribute('opacity', Math.max(0, 1 - t * 1.15).toFixed(2));
    });

    splash.remove();
    bubble.remove();
  }

  // ==================== DICE CUP OVERLAY ANIMATIONS ====================
  showCupShaking(captionText) {
    this.cupOverlay.classList.remove('hidden');
    this.cupCaption.textContent = captionText;
    this.cupVisual.innerHTML = this._cupSvg({ shaking: true, open: false, dieFace: null });
  }

  showCupOpenReveal(dieFace, captionHtml) {
    this.cupOverlay.classList.remove('hidden');
    this.cupCaption.innerHTML = captionHtml;
    this.cupVisual.innerHTML = this._cupSvg({ shaking: false, open: true, dieFace });
  }

  hideCupOverlay() {
    this.cupOverlay.classList.add('hidden');
    this.cupVisual.innerHTML = '';
    this.cupCaption.textContent = '';
  }

  _cupSvg({ shaking = false, open = false, dieFace = null }) {
    const isX = dieFace === 'X';
    const faceText = isX ? '×' : String(dieFace ?? '?');
    const dieMarkup = open ? `
      <g class="die-pop-reveal" style="transform-origin: 74px 86px;">
        <rect x="52" y="64" width="44" height="44" rx="10" fill="${isX ? '#fee2e2' : '#fffbeb'}" stroke="${isX ? '#dc2626' : '#d97706'}" stroke-width="3"/>
        <text x="74" y="95" text-anchor="middle" fill="${isX ? '#dc2626' : '#1f1407'}" font-size="28" font-weight="900">${faceText}</text>
      </g>
    ` : '';

    const cupCls = shaking ? 'cup-shaking' : (open ? 'cup-lid-open' : '');
    return `
      <svg viewBox="0 0 148 118" width="148" height="118">
        <!-- Base table shadow -->
        <ellipse cx="74" cy="106" rx="44" ry="9" fill="rgba(0,0,0,0.45)"/>
        ${dieMarkup}
        <!-- Bamboo / Wooden Dice Cup -->
        <g class="${cupCls}" style="transform-origin: 74px 66px;">
          <path d="M44 30 L104 30 L114 98 Q74 108 34 98 Z" fill="#9c5c26" stroke="#452107" stroke-width="3"/>
          <path d="M52 34 L56 96" stroke="#d89b56" stroke-width="4" stroke-linecap="round" opacity="0.45"/>
          <ellipse cx="74" cy="30" rx="30" ry="8" fill="#c78342" stroke="#452107" stroke-width="2.5"/>
          <!-- Decorative tribal band -->
          <path d="M40 62 Q74 70 108 62" fill="none" stroke="#f5c344" stroke-width="4" stroke-dasharray="6 4"/>
          <text x="74" y="88" text-anchor="middle" fill="#ffe9b0" font-size="14" font-weight="900" opacity="0.9">🎲</text>
        </g>
      </svg>
    `;
  }

  // Floating quick stamp bubble
  showStampPopup(senderName, colorKey, text) {
    const pal = PLAYER_PALETTE[colorKey] || PLAYER_PALETTE.yellow;
    const el = document.createElement('div');
    el.className = 'stamp-bubble';
    el.style.borderColor = pal.main;
    const leftPct = 10 + Math.floor(Math.random() * 44);
    const topPct = 16 + Math.floor(Math.random() * 48);
    el.style.left = `${leftPct}%`;
    el.style.top = `${topPct}%`;

    const senderEl = document.createElement('span');
    senderEl.className = 'stamp-sender';
    senderEl.style.color = pal.dark;
    senderEl.textContent = senderName;

    const msgEl = document.createElement('span');
    msgEl.textContent = text;

    el.appendChild(senderEl);
    el.appendChild(msgEl);
    this.stampLayer.appendChild(el);
    setTimeout(() => el.remove(), 2500);
  }

  _tween(durationMs, onFrame) {
    return new Promise((resolve) => {
      const start = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - start) / durationMs);
        onFrame(t);
        if (t < 1) {
          requestAnimationFrame(step);
        } else {
          resolve();
        }
      };
      requestAnimationFrame(step);
    });
  }

  _sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }
}

window.PLAYER_PALETTE = PLAYER_PALETTE;
window.GOAL_CIRCLED = GOAL_CIRCLED;
window.BoardView = BoardView;

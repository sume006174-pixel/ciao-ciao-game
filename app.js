/* ==========================================================================
   チャオチャオ (Ciao, Ciao...) - Online Multiplayer Game Engine & Sync
   ========================================================================== */

// Google Apps Script Web App URL (gas_history_code.txt をデプロイしたURLを貼ると全員で直近100戦を共有できます)
const HISTORY_API_URL = "https://script.google.com/macros/s/AKfycbxqW7KvNZbpc6LReEyDA9QaBFic2b0NWLh03sPYUSs8mb7qQBJB692DxfzN-rsLRsFk/exec";

// チャオチャオ専用の固定ランダム英数字トピック名 (ntfy.sh SSE + POST)
const NTFY_TOPIC = "ciaociao-jungle-k9m4v7x2p8q5";
const NTFY_BASE_URL = `https://ntfy.sh/${NTFY_TOPIC}`;

const PLAYER_COLORS = ['red', 'blue', 'yellow', 'green'];
const DIE_FACES = [1, 2, 3, 4, 'X', 'X'];
const STORAGE_NAME_KEY = 'ciaociao_player_name';
const STORAGE_HISTORY_KEY = 'ciaociao_match_history_v1';
const STORAGE_CLIENT_KEY = 'ciaociao_tab_client_id';
const MAX_HISTORY_COUNT = 100;

/* ==================== UTILITY HELPERS ==================== */
function getOrCreateClientId() {
  // Always generate a unique ID per tab/load so duplicated tabs never collide
  const rnd = Math.random().toString(36).slice(2, 8);
  return `p_${Date.now().toString(36)}_${rnd}`;
}

function makeId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function formatDateTime(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function secureRandomInt(maxExclusive) {
  if (window.crypto && window.crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return arr[0] % maxExclusive;
  }
  return Math.floor(Math.random() * maxExclusive);
}

// SHA-256 commitment (with deterministic JS fallback for non-HTTPS LAN contexts)
async function computeCommitHash(text) {
  if (window.crypto && window.crypto.subtle && window.TextEncoder) {
    try {
      const buf = new TextEncoder().encode(text);
      const digest = await window.crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch (_) {
      // Fallback below
    }
  }
  // FNV-1a 64-bit-like dual-hash fallback
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ==================== MAIN APPLICATION ==================== */
class CiaoCiaoApp {
  constructor() {
    this.myClientId = getOrCreateClientId();
    this.myName = localStorage.getItem(STORAGE_NAME_KEY) || '';
    this.audio = new window.AudioEngine();
    this.board = new window.BoardView(
      document.getElementById('board-svg'),
      document.getElementById('cup-overlay'),
      document.getElementById('cup-visual'),
      document.getElementById('cup-caption'),
      document.getElementById('stamp-layer')
    );

    // Network & Room state
    this.role = null;          // 'host' | 'guest' | null
    this.roomId = null;
    this.hostId = null;
    this.joined = false;
    this.sse = null;
    this.sseReconnectTimer = null;
    this.lobbyBroadcastTimer = null;
    this.joinRetryTimer = null;
    this.revealRetryTimer = null;
    this.pendingActionTimer = null;
    this.hostAdvanceTimer = null;

    this.seq = 0;              // Host outgoing sequence counter
    this.lastSeq = 0;          // Client last applied sequence
    this.eventIdCounter = 0;   // Host animation event counter
    this.lastAnimEventId = 0;  // Client last played animation eventId
    this.processedActionIds = new Set();
    this.seenMsgIds = new Set();
    this.seenStampIds = new Set();
    this.savedMatchIds = new Set();
    this.ntfyCooldownUntil = 0;
    this.localChannel = (typeof BroadcastChannel !== 'undefined')
      ? new BroadcastChannel(`ciaociao_sync_${NTFY_TOPIC}`)
      : null;
    if (this.localChannel) {
      this.localChannel.onmessage = (ev) => {
        if (ev && ev.data && ev.data.type) {
          this._onTransportMessage(ev.data);
        }
      };
    }

    // Lobby & Game state
    this.roomMembers = [];     // [{ id, name, color, isHost }]
    this.gameState = null;     // Authoritative game state snapshot
    this.localSecretRoll = null; // { turnId, dieValue, rollNonce, commitHash } -> NEVER sent until doubt!
    this.peekVisible = true;
    this.isAnimating = false;
    this.pendingAction = null; // { actionId, type, payload } for auto-retry

    this._bindDom();
    this._setupMobileViewportGuards();
    this._registerServiceWorker();
    this._initUI();
  }

  /* ==================== DOM BINDING ==================== */
  _bindDom() {
    this.$ = (id) => document.getElementById(id);

    this.screens = {
      title: this.$('screen-title'),
      lobby: this.$('screen-lobby'),
      game:  this.$('screen-game')
    };

    // Title
    this.$('input-player-name').value = this.myName;
    this.$('input-player-name').addEventListener('input', (e) => {
      this.myName = e.target.value.trim();
      localStorage.setItem(STORAGE_NAME_KEY, this.myName);
    });

    this.$('btn-create-room').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.startAsHost();
    });

    this.$('btn-join-room').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.startAsGuest();
    });

    this.$('btn-open-history').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.openHistoryModal();
    });

    // Rules & Mute buttons
    ['btn-title-rules', 'btn-lobby-rules', 'btn-game-rules'].forEach((id) => {
      this.$(id).addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playClick();
        this.openModal('modal-rules');
      });
    });

    ['btn-title-mute', 'btn-game-mute'].forEach((id) => {
      this.$(id).addEventListener('click', () => {
        this.audio.toggleMute();
        this._syncMuteButtons();
      });
    });

    // Lobby actions
    this.$('btn-start-game').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.hostStartGame();
    });

    this.$('btn-lobby-reset').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.resetConnection();
    });

    this.$('btn-lobby-home').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.returnToTitle();
    });

    // Game menu modal
    this.$('btn-game-menu').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.$('menu-home-confirm').classList.add('hidden');
      this.openModal('modal-menu');
    });

    this.$('btn-menu-reset').addEventListener('click', () => {
      this.audio.playClick();
      this.closeModal('modal-menu');
      this.resetConnection();
    });

    this.$('btn-menu-rules').addEventListener('click', () => {
      this.audio.playClick();
      this.closeModal('modal-menu');
      this.openModal('modal-rules');
    });

    this.$('btn-menu-history').addEventListener('click', () => {
      this.audio.playClick();
      this.closeModal('modal-menu');
      this.openHistoryModal();
    });

    this.$('btn-menu-home').addEventListener('click', () => {
      this.audio.playClick();
      this.$('menu-home-confirm').classList.remove('hidden');
    });

    this.$('btn-confirm-home-no').addEventListener('click', () => {
      this.audio.playClick();
      this.$('menu-home-confirm').classList.add('hidden');
    });

    this.$('btn-confirm-home-yes').addEventListener('click', () => {
      this.audio.playClick();
      this.closeModal('modal-menu');
      this.returnToTitle();
    });

    // History refresh
    this.$('btn-refresh-history').addEventListener('click', () => {
      this.audio.playClick();
      this.refreshHistory(true);
    });

    // Result modal actions
    this.$('btn-rematch').addEventListener('click', () => {
      this.audio.playClick();
      this.hostBackToLobby();
    });

    this.$('btn-result-history').addEventListener('click', () => {
      this.audio.playClick();
      this.openHistoryModal();
    });

    this.$('btn-result-home').addEventListener('click', () => {
      this.audio.playClick();
      this.closeModal('modal-result');
      this.returnToTitle();
    });

    // Quick stamps
    this.$('stamp-bar').addEventListener('click', (e) => {
      const btn = e.target.closest('.stamp-btn');
      if (!btn) return;
      this.audio.unlock();
      this.sendStamp(btn.dataset.stamp);
    });

    // Modal close buttons & backdrop click
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playClick();
        this.closeModal(btn.dataset.closeModal);
      });
    });

    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd && bd.id !== 'modal-result') {
          this.audio.playClick();
          this.closeModal(bd.id);
        }
      });
    });
  }

  _setupMobileViewportGuards() {
    // Prevent iPhone Safari bounce/scroll everywhere EXCEPT scrollable modals & inputs
    document.addEventListener('touchmove', (e) => {
      if (e.target.closest('[data-scrollable="true"]')) return;
      if (e.target.closest('#stamp-bar')) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      e.preventDefault();
    }, { passive: false });

    // Unlock Web Audio on first touch
    const unlockOnce = () => {
      this.audio.unlock();
      window.removeEventListener('pointerdown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
  }

  _registerServiceWorker() {
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  _initUI() {
    this._syncMuteButtons();
    this.showScreen('title');
  }

  _syncMuteButtons() {
    const muted = this.audio.isMuted();
    this.$('btn-title-mute').textContent = muted ? '🔇 OFF' : '🔊 ON';
    this.$('btn-game-mute').textContent = muted ? '🔇' : '🔊';
  }

  showScreen(name) {
    Object.entries(this.screens).forEach(([k, el]) => {
      el.classList.toggle('active', k === name);
    });
  }

  openModal(id) {
    this.$(id).classList.remove('hidden');
  }

  closeModal(id) {
    this.$(id).classList.add('hidden');
  }

  showToast(message, isError = false) {
    const container = this.$('toast-container');
    const el = document.createElement('div');
    el.className = `toast${isError ? ' error' : ''}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 2700);
  }

  _validatePlayerName() {
    const raw = this.$('input-player-name').value.trim();
    if (!raw) {
      this.showToast('探検家のなまえを入力してください！', true);
      this.$('input-player-name').focus();
      return null;
    }
    this.myName = raw.slice(0, 10);
    localStorage.setItem(STORAGE_NAME_KEY, this.myName);
    return this.myName;
  }

  /* ==================== NETWORK LAYER (ntfy.sh SSE + POST) ==================== */
  _connectSSE() {
    this._disconnectSSE();
    this._setConnStatus('connecting');

    // NO "since" query parameter so past logs are NEVER replayed
    const es = new EventSource(`${NTFY_BASE_URL}/sse`);
    this.sse = es;

    es.onopen = () => {
      this._setConnStatus('online');
      // Immediately announce on open
      if (this.role === 'host') {
        if (this.gameState) {
          this._hostBroadcastGameState(true);
        } else {
          this._hostBroadcastRoomState(true);
        }
      } else if (this.role === 'guest') {
        if (!this.joined) {
          this._guestSendJoin();
        } else {
          this._sendMessage({ type: 'SYNC_REQ', roomId: this.roomId, clientId: this.myClientId });
        }
      }
    };

    es.onmessage = (event) => {
      if (!event.data) return;
      try {
        const wrapper = JSON.parse(event.data);
        if (wrapper.event !== 'message' || !wrapper.message) return;
        const msg = JSON.parse(wrapper.message);
        if (!msg || !msg.type) return;
        this._onTransportMessage(msg);
      } catch (_) {
        // Ignore non-JSON keepalives/noise
      }
    };

    es.onerror = () => {
      this._setConnStatus('reconnecting');
      if (this.sse === es) {
        es.close();
        this.sse = null;
      }
      clearTimeout(this.sseReconnectTimer);
      if (this.role) {
        this.sseReconnectTimer = setTimeout(() => {
          if (this.role) this._connectSSE();
        }, 2500);
      }
    };
  }

  _disconnectSSE() {
    clearTimeout(this.sseReconnectTimer);
    if (this.sse) {
      this.sse.close();
      this.sse = null;
    }
  }

  _setConnStatus(status) {
    const lobbyBadge = this.$('lobby-conn-badge');
    const gameDot = this.$('game-conn-dot');
    if (status === 'online') {
      lobbyBadge.textContent = '● オンライン';
      lobbyBadge.classList.remove('reconnecting');
      gameDot.classList.remove('reconnecting');
    } else {
      lobbyBadge.textContent = '● 再接続中…';
      lobbyBadge.classList.add('reconnecting');
      gameDot.classList.add('reconnecting');
    }
  }

  _onTransportMessage(msg) {
    if (!msg || !msg.type) return;
    if (msg.msgId) {
      if (this.seenMsgIds.has(msg.msgId)) return;
      this.seenMsgIds.add(msg.msgId);
      if (this.seenMsgIds.size > 400) {
        const first = this.seenMsgIds.values().next().value;
        this.seenMsgIds.delete(first);
      }
    }
    this._handleIncomingMessage(msg);
  }

  async _sendMessage(payload) {
    const packet = {
      msgId: makeId('m'),
      ...payload
    };

    // Mirror to same-browser BroadcastChannel (zero impact across separate iPhones, instant sync across local tabs)
    if (this.localChannel) {
      try {
        this.localChannel.postMessage(packet);
      } catch (_) {}
    }

    // Primary online transport: ntfy.sh POST (with automatic 429 cooldown protection)
    const now = Date.now();
    const isHeartbeat = (payload.type === 'ROOM_STATE' || payload.type === 'JOIN');
    if (isHeartbeat && now < this.ntfyCooldownUntil) {
      return;
    }

    try {
      const resp = await fetch(NTFY_BASE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body: JSON.stringify(packet)
      });
      if (resp && resp.status === 429) {
        const retrySec = Number(resp.headers.get('Retry-After')) || 5;
        this.ntfyCooldownUntil = Date.now() + Math.max(5, retrySec) * 1000;
      }
    } catch (_) {
      // Transient failure; retries & host heartbeat will recover
    }
  }

  /* ==================== HOST / GUEST ENTRY (STRICT SEPARATION) ==================== */
  startAsHost() {
    if (!this._validatePlayerName()) return;
    this._clearAllTimers();

    this.role = 'host';
    this.roomId = makeId('room');
    this.hostId = this.myClientId;
    this.joined = true;
    this.seq = 1;
    this.lastSeq = 1;
    this.eventIdCounter = 0;
    this.lastAnimEventId = 0;
    this.processedActionIds.clear();
    this.gameState = null;
    this.localSecretRoll = null;

    this.roomMembers = [
      { id: this.myClientId, name: this.myName, color: PLAYER_COLORS[0], isHost: true }
    ];

    this.showScreen('lobby');
    this._renderLobby();
    this._connectSSE();

    // Host broadcasts ROOM_STATE every 4 seconds while waiting in lobby
    this.lobbyBroadcastTimer = setInterval(() => {
      if (this.role === 'host' && !this.gameState) {
        this._hostBroadcastRoomState(false);
      }
    }, 4000);
  }

  startAsGuest() {
    if (!this._validatePlayerName()) return;
    this._clearAllTimers();

    // Guest NEVER auto-promotes to host
    this.role = 'guest';
    this.roomId = null;
    this.hostId = null;
    this.joined = false;
    this.seq = 0;
    this.lastSeq = 0;
    this.lastAnimEventId = 0;
    this.roomMembers = [];
    this.gameState = null;
    this.localSecretRoll = null;

    this.showScreen('lobby');
    this._renderLobby();
    this._connectSSE();

    // Guest resends JOIN every 2.5 seconds until included in host's ROOM_STATE
    this.joinRetryTimer = setInterval(() => {
      if (this.role === 'guest' && !this.joined) {
        this._guestSendJoin();
      }
    }, 2500);
  }

  _guestSendJoin() {
    this._sendMessage({
      type: 'JOIN',
      roomId: this.roomId || null,
      clientId: this.myClientId,
      name: this.myName
    });
  }

  _hostBroadcastRoomState(bumpSeq = true) {
    if (this.role !== 'host') return;
    if (bumpSeq) this.seq += 1;
    this._sendMessage({
      type: 'ROOM_STATE',
      roomId: this.roomId,
      hostId: this.hostId,
      seq: this.seq,
      members: this.roomMembers
    });
  }

  _hostBroadcastGameState(isSync = false) {
    if (this.role !== 'host' || !this.gameState) return;
    if (!isSync) this.seq += 1;
    this._sendMessage({
      type: 'GAME_STATE',
      roomId: this.roomId,
      hostId: this.hostId,
      seq: this.seq,
      isSync,
      members: this.roomMembers,
      state: this.gameState
    });
  }

  resetConnection() {
    if (!this.role) return;
    this.showToast('通信をリセットして最新状態に同期しています…');
    this._connectSSE();
    if (this.role === 'host') {
      if (this.gameState) {
        this._hostBroadcastGameState(true);
      } else {
        this._hostBroadcastRoomState(true);
      }
    } else if (this.role === 'guest') {
      if (!this.joined) {
        this._guestSendJoin();
      } else {
        this._sendMessage({ type: 'SYNC_REQ', roomId: this.roomId, clientId: this.myClientId });
      }
    }
  }

  returnToTitle() {
    if (this.role && this.roomId) {
      this._sendMessage({
        type: 'LEAVE',
        roomId: this.roomId,
        clientId: this.myClientId
      });
    }
    this._clearAllTimers();
    this._disconnectSSE();
    this.role = null;
    this.roomId = null;
    this.hostId = null;
    this.joined = false;
    this.roomMembers = [];
    this.gameState = null;
    this.localSecretRoll = null;
    this.board.hideCupOverlay();
    this.closeModal('modal-result');
    this.closeModal('modal-menu');
    this.showScreen('title');
  }

  _clearAllTimers() {
    clearInterval(this.lobbyBroadcastTimer);
    clearInterval(this.joinRetryTimer);
    clearInterval(this.revealRetryTimer);
    clearInterval(this.pendingActionTimer);
    clearTimeout(this.hostAdvanceTimer);
    this.lobbyBroadcastTimer = null;
    this.joinRetryTimer = null;
    this.revealRetryTimer = null;
    this.pendingActionTimer = null;
    this.hostAdvanceTimer = null;
    this.pendingAction = null;
  }

  /* ==================== MESSAGE DISPATCH ==================== */
  _handleIncomingMessage(msg) {
    if (!this.role) return;

    // Quick stamps (always processed if matching room)
    if (msg.type === 'STAMP') {
      if (this.roomId && msg.roomId === this.roomId) {
        if (this.seenStampIds.has(msg.stampId)) return;
        this.seenStampIds.add(msg.stampId);
        this.audio.playStamp();
        this.board.showStampPopup(msg.senderName, msg.color, msg.text);
      }
      return;
    }

    // ---- HOST HANDLERS ----
    if (this.role === 'host') {
      if (msg.type === 'JOIN') {
        this._hostHandleJoin(msg);
        return;
      }
      if (msg.roomId && msg.roomId !== this.roomId) return;

      if (msg.type === 'SYNC_REQ') {
        if (this.gameState) {
          this._hostBroadcastGameState(true);
        } else {
          this._hostBroadcastRoomState(false);
        }
        return;
      }

      if (msg.type === 'LEAVE' && !this.gameState) {
        if (msg.clientId && msg.clientId !== this.myClientId) {
          const before = this.roomMembers.length;
          this.roomMembers = this.roomMembers.filter((m) => m.id !== msg.clientId);
          if (this.roomMembers.length !== before) {
            this.roomMembers.forEach((m, idx) => { m.color = PLAYER_COLORS[idx]; });
            this._renderLobby();
            this._hostBroadcastRoomState(true);
          }
        }
        return;
      }

      if (msg.type === 'ACTION_ROLLED') {
        this._hostHandleRolled(msg);
      } else if (msg.type === 'ACTION_DECLARE') {
        this._hostHandleDeclare(msg);
      } else if (msg.type === 'ACTION_DOUBT_CHOICE') {
        this._hostHandleDoubtChoice(msg);
      } else if (msg.type === 'ACTION_REVEAL') {
        this._hostHandleReveal(msg);
      }
      return;
    }

    // ---- GUEST HANDLERS ----
    if (this.role === 'guest') {
      if (msg.type === 'ROOM_STATE') {
        this._guestHandleRoomState(msg);
      } else if (msg.type === 'GAME_STATE') {
        this._guestHandleGameState(msg);
      }
    }
  }

  _hostHandleJoin(msg) {
    if (!msg.clientId || msg.clientId === this.myClientId) return;
    // Accept JOIN even when roomId is omitted/null (or matches our roomId)
    if (msg.roomId && msg.roomId !== this.roomId) return;

    // If game already running and member belongs to this game, send full sync
    if (this.gameState) {
      if (this.roomMembers.some((m) => m.id === msg.clientId)) {
        this._hostBroadcastGameState(true);
      }
      return;
    }

    const cleanName = String(msg.name || '探検家').trim().slice(0, 10) || '探検家';
    const existing = this.roomMembers.find((m) => m.id === msg.clientId);
    if (existing) {
      existing.name = cleanName;
      this._renderLobby();
      this._hostBroadcastRoomState(true);
      return;
    }

    if (this.roomMembers.length >= 4) {
      return; // Room full
    }

    const color = PLAYER_COLORS[this.roomMembers.length];
    this.roomMembers.push({
      id: msg.clientId,
      name: cleanName,
      color,
      isHost: false
    });
    this.audio.playBelieve();
    this.showToast(`${cleanName} さんが合流しました！`);
    this._renderLobby();
    // Immediately reply with ROOM_STATE
    this._hostBroadcastRoomState(true);
  }

  _guestHandleRoomState(msg) {
    if (!Array.isArray(msg.members)) return;
    const amIIncluded = msg.members.some((m) => m.id === this.myClientId);

    if (!this.joined) {
      if (!amIIncluded) return; // Still waiting for host to include me
      this.joined = true;
      this.roomId = msg.roomId;
      this.hostId = msg.hostId;
      this.lastSeq = msg.seq || 0;
      clearInterval(this.joinRetryTimer);
      this.joinRetryTimer = null;
      this.audio.playBelieve();
      this.showToast('ホストの部屋に合流しました！');
    } else {
      if (msg.roomId !== this.roomId) return;
      if (msg.seq < this.lastSeq) return;
      this.lastSeq = msg.seq;
    }

    // Back to lobby (e.g. rematch)
    this.roomMembers = msg.members;
    if (this.gameState) {
      this.gameState = null;
      this.localSecretRoll = null;
      this.board.hideCupOverlay();
      this.closeModal('modal-result');
      this.showScreen('lobby');
    }
    this._renderLobby();
  }

  _guestHandleGameState(msg) {
    if (!msg.state) return;
    // Allow direct rejoin if our clientId is in the game
    if (!this.joined) {
      if (!msg.state.players?.some((p) => p.id === this.myClientId)) return;
      this.joined = true;
      this.roomId = msg.roomId;
      this.hostId = msg.hostId;
      clearInterval(this.joinRetryTimer);
      this.joinRetryTimer = null;
    }
    if (msg.roomId !== this.roomId) return;
    if (!msg.isSync && msg.seq <= this.lastSeq) return;
    this.lastSeq = Math.max(this.lastSeq, msg.seq || 0);

    if (Array.isArray(msg.members)) {
      this.roomMembers = msg.members;
    }

    // Stop retrying pending action if state progressed
    this._clearPendingActionIfAcked(msg.state);
    this._applyGameState(msg.state);
  }

  /* ==================== LOBBY RENDERING ==================== */
  _renderLobby() {
    const isHost = this.role === 'host';
    this.$('lobby-role-badge').textContent = isHost ? '👑 あなたがホスト' : '🙋 参加者（ゲスト）';

    const count = this.roomMembers.length;
    this.$('lobby-member-count').textContent = `${count} / 4人`;

    if (isHost) {
      this.$('lobby-status-text').textContent = count < 2
        ? 'あと1人以上の合流を待っています…（4秒ごとに配信中）'
        : `${count}人揃いました！いつでもゲームスタートできます`;
      this.$('btn-start-game').classList.remove('hidden');
      this.$('btn-start-game').disabled = count < 2 || count > 4;
      this.$('guest-wait-banner').classList.add('hidden');
    } else {
      this.$('btn-start-game').classList.add('hidden');
      this.$('guest-wait-banner').classList.remove('hidden');
      if (!this.joined) {
        this.$('lobby-status-text').textContent = 'ホストの部屋を探して合流リクエストを送信中…';
        this.$('guest-wait-banner').textContent = '📡 ホストを探しています…（2.5秒ごとに自動再送中）';
      } else {
        this.$('lobby-status-text').textContent = '合流完了！ホストの開始を待っています';
        this.$('guest-wait-banner').textContent = '⏳ ホストがゲームを開始するのを待っています…';
      }
    }

    const listEl = this.$('lobby-member-list');
    listEl.innerHTML = '';

    for (let i = 0; i < 4; i++) {
      const m = this.roomMembers[i];
      const pal = window.PLAYER_PALETTE[PLAYER_COLORS[i]];
      const li = document.createElement('li');

      if (m) {
        const isMe = m.id === this.myClientId;
        li.className = `member-slot${isMe ? ' is-me' : ''}`;
        li.innerHTML = `
          <div class="member-color-dot" style="background:${pal.main}">${pal.label}</div>
          <div class="member-info">
            <div class="member-name">${escapeHtml(m.name)}</div>
            <div class="member-tags">
              ${m.isHost ? '<span class="mini-tag host">👑 ホスト</span>' : '<span class="mini-tag">参加者</span>'}
              ${isMe ? '<span class="mini-tag me">あなた</span>' : ''}
            </div>
          </div>
        `;
      } else {
        li.className = 'member-slot empty';
        li.innerHTML = `
          <div class="member-color-dot" style="background:${pal.main};opacity:0.45">${pal.label}</div>
          <div class="member-info">
            <div class="member-name">空きスロット（参加待ち）</div>
          </div>
        `;
      }
      listEl.appendChild(li);
    }
  }

  /* ==================== HOST GAME ENGINE (OFFICIAL RULES) ==================== */
  hostStartGame() {
    if (this.role !== 'host') return;
    if (this.roomMembers.length < 2 || this.roomMembers.length > 4) {
      this.showToast('2〜4人揃ってから開始してください', true);
      return;
    }

    clearTimeout(this.hostAdvanceTimer);
    this.processedActionIds.clear();
    this.localSecretRoll = null;

    const players = this.roomMembers.map((m, idx) => ({
      id: m.id,
      name: m.name,
      color: PLAYER_COLORS[idx],
      isHost: m.isHost,
      bridgePos: 0,      // 1 pawn placed at Start (0)
      reserve: 6,        // 6 pawns in reserve (total 7)
      goals: [],         // Occupied goal staircase numbers [1..8]
      fallen: 0,
      doubtWins: 0
    }));

    this.gameState = {
      matchId: makeId('match'),
      turnNumber: 1,
      turnId: makeId('turn'),
      turnIndex: 0,
      phase: 'ROLL',     // ROLL | DECLARE | DOUBT | REVEAL_WAIT | ADVANCING | RESOLVING | GAME_OVER
      players,
      turnCommitHash: null,
      declaredValue: null,
      doubtOrder: [],
      currentDoubterIndex: 0,
      believedIds: [],
      doubterId: null,
      lastAckActionId: null,
      animData: null,
      result: null
    };

    this._hostBroadcastGameState(false);
    this._applyGameState(this.gameState);
  }

  hostBackToLobby() {
    if (this.role !== 'host') return;
    clearTimeout(this.hostAdvanceTimer);
    this.gameState = null;
    this.localSecretRoll = null;
    this.processedActionIds.clear();
    this.board.hideCupOverlay();
    this.closeModal('modal-result');
    this.showScreen('lobby');
    this._renderLobby();
    this._hostBroadcastRoomState(true);
  }

  _hostHandleRolled(msg) {
    const gs = this.gameState;
    if (!gs || gs.phase !== 'ROLL') return;
    if (msg.turnId !== gs.turnId) return;
    if (this.processedActionIds.has(msg.actionId)) return;
    const active = gs.players[gs.turnIndex];
    if (!active || msg.clientId !== active.id) return;

    this.processedActionIds.add(msg.actionId);
    gs.lastAckActionId = msg.actionId;
    gs.turnCommitHash = msg.commitHash;
    gs.phase = 'DECLARE';
    gs.animData = {
      eventId: ++this.eventIdCounter,
      type: 'ROLLED',
      actorId: active.id
    };

    this._hostBroadcastGameState(false);
    this._applyGameState(gs);
  }

  _hostHandleDeclare(msg) {
    const gs = this.gameState;
    if (!gs || gs.phase !== 'DECLARE') return;
    if (msg.turnId !== gs.turnId) return;
    if (this.processedActionIds.has(msg.actionId)) return;
    const active = gs.players[gs.turnIndex];
    if (!active || msg.clientId !== active.id) return;

    const declared = Number(msg.declared);
    if (![1, 2, 3, 4].includes(declared)) return;

    this.processedActionIds.add(msg.actionId);
    gs.lastAckActionId = msg.actionId;
    gs.declaredValue = declared;

    // Build clockwise doubt order starting from active player's left neighbor
    const doubtOrder = [];
    const n = gs.players.length;
    for (let offset = 1; offset < n; offset++) {
      const p = gs.players[(gs.turnIndex + offset) % n];
      // Eligible to doubt if player has bridge/reserve pawn OR at least 1 goal pawn to bet
      const canDoubt = (p.bridgePos !== null) || (p.reserve > 0) || (p.goals.length > 0);
      if (canDoubt) doubtOrder.push(p.id);
    }

    gs.doubtOrder = doubtOrder;
    gs.currentDoubterIndex = 0;
    gs.believedIds = [];
    gs.doubterId = null;

    if (doubtOrder.length === 0) {
      // Everyone else is completely out (spectator): auto-advance without revealing die
      this._hostResolveAllBelieved();
      return;
    }

    gs.phase = 'DOUBT';
    gs.animData = {
      eventId: ++this.eventIdCounter,
      type: 'DECLARED',
      actorId: active.id,
      declared
    };

    this._hostBroadcastGameState(false);
    this._applyGameState(gs);
  }

  _hostHandleDoubtChoice(msg) {
    const gs = this.gameState;
    if (!gs || gs.phase !== 'DOUBT') return;
    if (msg.turnId !== gs.turnId) return;
    if (this.processedActionIds.has(msg.actionId)) return;

    const expectedDoubterId = gs.doubtOrder[gs.currentDoubterIndex];
    if (!expectedDoubterId || msg.clientId !== expectedDoubterId) return;

    this.processedActionIds.add(msg.actionId);
    gs.lastAckActionId = msg.actionId;

    if (msg.choice === 'BELIEVE') {
      gs.believedIds.push(msg.clientId);
      gs.currentDoubterIndex += 1;

      if (gs.currentDoubterIndex >= gs.doubtOrder.length) {
        this._hostResolveAllBelieved();
      } else {
        gs.animData = {
          eventId: ++this.eventIdCounter,
          type: 'BELIEVED',
          actorId: msg.clientId
        };
        this._hostBroadcastGameState(false);
        this._applyGameState(gs);
      }
      return;
    }

    if (msg.choice === 'DOUBT') {
      gs.doubterId = msg.clientId;
      const active = gs.players[gs.turnIndex];

      // If active player is the host itself, resolve immediately from host's private roll
      if (active.id === this.myClientId && this.localSecretRoll && this.localSecretRoll.turnId === gs.turnId) {
        this._hostResolveDoubt(this.localSecretRoll.dieValue);
        return;
      }

      // Otherwise request active guest to reveal their committed die
      gs.phase = 'REVEAL_WAIT';
      gs.animData = {
        eventId: ++this.eventIdCounter,
        type: 'DOUBT_CALLED',
        doubterId: msg.clientId
      };
      this._hostBroadcastGameState(false);
      this._applyGameState(gs);
    }
  }

  async _hostHandleReveal(msg) {
    const gs = this.gameState;
    if (!gs || gs.phase !== 'REVEAL_WAIT') return;
    if (msg.turnId !== gs.turnId) return;
    const active = gs.players[gs.turnIndex];
    if (!active || msg.clientId !== active.id) return;

    // Verify cryptographic commitment to prevent cheating
    const expected = await computeCommitHash(`${msg.turnId}:${msg.dieValue}:${msg.rollNonce}`);
    if (gs.turnCommitHash && expected !== gs.turnCommitHash) {
      return; // Invalid tampered reveal ignored
    }

    this._hostResolveDoubt(msg.dieValue);
  }

  _hostResolveAllBelieved() {
    const gs = this.gameState;
    const active = gs.players[gs.turnIndex];
    const prePlayers = deepClone(gs.players);
    const moveInfo = this._applyAdvance(active, gs.declaredValue, gs.players);

    gs.phase = 'ADVANCING';
    gs.animData = {
      eventId: ++this.eventIdCounter,
      type: 'BELIEVE_ADVANCE',
      prePlayers,
      moverId: active.id,
      declared: gs.declaredValue,
      moveInfo
    };

    this._hostBroadcastGameState(false);
    this._applyGameState(gs);

    clearTimeout(this.hostAdvanceTimer);
    this.hostAdvanceTimer = setTimeout(() => {
      this._hostFinishTurn();
    }, 1750);
  }

  _hostResolveDoubt(actualDie) {
    const gs = this.gameState;
    const active = gs.players[gs.turnIndex];
    const doubter = gs.players.find((p) => p.id === gs.doubterId);
    if (!active || !doubter) return;

    const prePlayers = deepClone(gs.players);
    const declared = gs.declaredValue;
    const isTruth = (actualDie !== 'X' && Number(actualDie) === declared);

    let loser;
    let winner;
    let fallInfo;
    let moveInfo;

    if (isTruth) {
      // Declaration was TRUE -> Doubter falls, Active player advances
      loser = doubter;
      winner = active;
      fallInfo = this._applyFall(doubter);
      moveInfo = this._applyAdvance(active, declared, gs.players);
    } else {
      // Declaration was a LIE -> Active player falls, Doubter advances
      loser = active;
      winner = doubter;
      doubter.doubtWins += 1;
      fallInfo = this._applyFall(active);
      moveInfo = this._applyAdvance(doubter, declared, gs.players);
    }

    gs.phase = 'RESOLVING';
    gs.animData = {
      eventId: ++this.eventIdCounter,
      type: 'DOUBT_REVEAL',
      prePlayers,
      rollerId: active.id,
      doubterId: doubter.id,
      declared,
      actualDie,
      isTruth,
      loserId: loser.id,
      winnerId: winner.id,
      fallInfo,
      moveInfo
    };

    this._hostBroadcastGameState(false);
    this._applyGameState(gs);

    clearTimeout(this.hostAdvanceTimer);
    this.hostAdvanceTimer = setTimeout(() => {
      this._hostFinishTurn();
    }, 4100);
  }

  _findLowestEmptyGoalSlot(players) {
    const used = new Set();
    players.forEach((p) => p.goals.forEach((s) => used.add(s)));
    for (let s = 1; s <= 8; s++) {
      if (!used.has(s)) return s;
    }
    return 9;
  }

  _applyAdvance(player, steps, players) {
    if (player.bridgePos === null) {
      return { moved: false, fromPos: null, toPos: null, steps, reachedGoalSlot: null, replenished: false };
    }
    const fromPos = player.bridgePos;
    const nextPos = fromPos + steps;
    if (nextPos >= 9) {
      const slot = this._findLowestEmptyGoalSlot(players);
      player.goals.push(slot);
      player.goals.sort((a, b) => a - b);
      let replenished = false;
      if (player.reserve > 0) {
        player.reserve -= 1;
        player.bridgePos = 0;
        replenished = true;
      } else {
        player.bridgePos = null;
      }
      return { moved: true, fromPos, toPos: 9, steps, reachedGoalSlot: slot, replenished };
    }
    player.bridgePos = nextPos;
    return { moved: true, fromPos, toPos: nextPos, steps, reachedGoalSlot: null, replenished: false };
  }

  _applyFall(player) {
    if (player.bridgePos !== null) {
      const fromPos = player.bridgePos;
      player.fallen += 1;
      let replenished = false;
      if (player.reserve > 0) {
        player.reserve -= 1;
        player.bridgePos = 0;
        replenished = true;
      } else {
        player.bridgePos = null;
      }
      return { fell: true, origin: { type: 'bridge', pos: fromPos }, lostGoalSlot: null, replenished };
    }

    // Official rule: no bridge/reserve pawns -> lose highest-numbered goal pawn
    if (player.goals.length > 0) {
      const maxSlot = Math.max(...player.goals);
      player.goals = player.goals.filter((s) => s !== maxSlot);
      player.fallen += 1;
      return { fell: true, origin: { type: 'goal', slot: maxSlot }, lostGoalSlot: maxSlot, replenished: false };
    }

    return { fell: false, origin: null, lostGoalSlot: null, replenished: false };
  }

  _checkGameOver(players) {
    // 1. Immediate Victory: 3 goals
    const threeGoalWinner = players.find((p) => p.goals.length >= 3);
    if (threeGoalWinner) {
      return {
        ended: true,
        reason: 'THREE_GOALS',
        ...this._buildRankings(players, threeGoalWinner.id)
      };
    }

    // 2. All pawns exhausted (bridgePos === null && reserve === 0 for all)
    const allOut = players.every((p) => p.bridgePos === null && p.reserve === 0);
    if (allOut) {
      return {
        ended: true,
        reason: 'ALL_EXHAUSTED',
        ...this._buildRankings(players, null)
      };
    }

    return { ended: false };
  }

  _buildRankings(players, instantWinnerId) {
    const enriched = players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      goals: p.goals.length,
      goalSlots: [...p.goals],
      goalPoints: p.goals.reduce((a, b) => a + b, 0),
      fallen: p.fallen,
      doubtWins: p.doubtWins,
      isInstantWinner: p.id === instantWinnerId
    }));

    enriched.sort((a, b) => {
      if (a.isInstantWinner !== b.isInstantWinner) return a.isInstantWinner ? -1 : 1;
      if (b.goals !== a.goals) return b.goals - a.goals;
      if (b.goalPoints !== a.goalPoints) return b.goalPoints - a.goalPoints;
      return b.doubtWins - a.doubtWins;
    });

    // Assign exact competition ranks (ties on goals + goalPoints share rank)
    enriched.forEach((item, idx) => {
      if (idx === 0) {
        item.rank = 1;
      } else {
        const prev = enriched[idx - 1];
        const tied =
          item.isInstantWinner === prev.isInstantWinner &&
          item.goals === prev.goals &&
          item.goalPoints === prev.goalPoints;
        item.rank = tied ? prev.rank : idx + 1;
      }
      item.isWinner = item.rank === 1;
    });

    const winners = enriched.filter((r) => r.rank === 1);
    return {
      isDraw: winners.length > 1,
      winners: winners.map((w) => w.name),
      rankings: enriched
    };
  }

  _hostFinishTurn() {
    const gs = this.gameState;
    if (!gs || gs.phase === 'GAME_OVER') return;

    const endCheck = this._checkGameOver(gs.players);
    if (endCheck.ended) {
      gs.phase = 'GAME_OVER';
      gs.result = {
        matchId: gs.matchId,
        playedAt: formatDateTime(new Date()),
        playerCount: gs.players.length,
        reason: endCheck.reason,
        isDraw: endCheck.isDraw,
        winners: endCheck.winners,
        rankings: endCheck.rankings
      };
      gs.animData = {
        eventId: ++this.eventIdCounter,
        type: 'GAME_OVER'
      };
      this._hostBroadcastGameState(false);
      this._applyGameState(gs);
      return;
    }

    // Advance turn clockwise to next player who has a pawn on bridge (skipping 0-pawn players)
    const n = gs.players.length;
    let nextIdx = gs.turnIndex;
    for (let step = 1; step <= n; step++) {
      const candidate = (gs.turnIndex + step) % n;
      if (gs.players[candidate].bridgePos !== null) {
        nextIdx = candidate;
        break;
      }
    }

    gs.turnNumber += 1;
    gs.turnId = makeId('turn');
    gs.turnIndex = nextIdx;
    gs.phase = 'ROLL';
    gs.turnCommitHash = null;
    gs.declaredValue = null;
    gs.doubtOrder = [];
    gs.currentDoubterIndex = 0;
    gs.believedIds = [];
    gs.doubterId = null;
    gs.animData = {
      eventId: ++this.eventIdCounter,
      type: 'NEW_TURN',
      turnIndex: nextIdx
    };

    this._hostBroadcastGameState(false);
    this._applyGameState(gs);
  }

  /* ==================== PLAYER ACTIONS (LOCAL & NETWORKED) ==================== */
  _dispatchAction(type, payload) {
    const actionId = makeId('act');
    const msg = {
      type,
      actionId,
      roomId: this.roomId,
      clientId: this.myClientId,
      ...payload
    };

    if (this.role === 'host') {
      this._handleIncomingMessage(msg);
      return;
    }

    // Guest sends to host with automatic retry until acknowledged
    this.pendingAction = { actionId, msg };
    this._sendMessage(msg);
    clearInterval(this.pendingActionTimer);
    this.pendingActionTimer = setInterval(() => {
      if (this.pendingAction && this.pendingAction.actionId === actionId && this.role === 'guest') {
        this._sendMessage(msg);
      } else {
        clearInterval(this.pendingActionTimer);
      }
    }, 2400);
  }

  _clearPendingActionIfAcked(state) {
    if (!this.pendingAction) return;
    if (state.lastAckActionId === this.pendingAction.actionId || state.phase === 'GAME_OVER') {
      this.pendingAction = null;
      clearInterval(this.pendingActionTimer);
      this.pendingActionTimer = null;
    }
  }

  async onClickRoll() {
    const gs = this.gameState;
    if (!gs || gs.phase !== 'ROLL') return;
    const active = gs.players[gs.turnIndex];
    if (!active || active.id !== this.myClientId) return;
    if (this._rollingLockTurnId === gs.turnId) return;
    this._rollingLockTurnId = gs.turnId;

    const rollBtn = this.$('btn-roll-dice');
    if (rollBtn) rollBtn.disabled = true;

    this.audio.unlock();

    // Roll die locally so ONLY the active player's device knows the real outcome!
    const turnId = gs.turnId;
    const dieValue = DIE_FACES[secureRandomInt(DIE_FACES.length)];
    const rollNonce = makeId('n');
    const commitHash = await computeCommitHash(`${turnId}:${dieValue}:${rollNonce}`);

    this.localSecretRoll = {
      turnId,
      dieValue,
      rollNonce,
      commitHash
    };
    this.peekVisible = true;

    // Local cup shake animation & sound
    this.audio.playCupShake();
    this.board.showCupShaking('🎲 カラカラ… 筒を振っています！');

    setTimeout(() => {
      this.board.hideCupOverlay();
      if (!this.gameState || this.gameState.turnId !== turnId || this.gameState.phase !== 'ROLL') return;
      this.audio.playPeek();
      // Send ONLY commitHash — NEVER dieValue!
      this._dispatchAction('ACTION_ROLLED', {
        turnId,
        commitHash
      });
    }, 760);
  }

  onClickDeclare(num) {
    const gs = this.gameState;
    if (!gs || gs.phase !== 'DECLARE') return;
    const active = gs.players[gs.turnIndex];
    if (!active || active.id !== this.myClientId) return;
    if (this._declaredLockTurnId === gs.turnId) return;
    this._declaredLockTurnId = gs.turnId;
    document.querySelectorAll('.declare-btn').forEach((b) => { b.disabled = true; });

    this.audio.playDeclare();
    this._dispatchAction('ACTION_DECLARE', {
      turnId: gs.turnId,
      declared: num
    });
  }

  onClickDoubtChoice(choice) {
    const gs = this.gameState;
    if (!gs || gs.phase !== 'DOUBT') return;
    if (gs.doubtOrder[gs.currentDoubterIndex] !== this.myClientId) return;
    if (this._doubtLockTurnId === gs.turnId) return;
    this._doubtLockTurnId = gs.turnId;
    const b1 = this.$('btn-believe');
    const b2 = this.$('btn-doubt');
    if (b1) b1.disabled = true;
    if (b2) b2.disabled = true;

    if (choice === 'BELIEVE') {
      this.audio.playBelieve();
    } else {
      this.audio.playClick();
    }

    this._dispatchAction('ACTION_DOUBT_CHOICE', {
      turnId: gs.turnId,
      choice
    });
  }

  sendStamp(text) {
    if (!this.roomId || !this.gameState) return;
    const me = this.gameState.players.find((p) => p.id === this.myClientId);
    const stampId = makeId('st');
    const payload = {
      type: 'STAMP',
      roomId: this.roomId,
      stampId,
      senderId: this.myClientId,
      senderName: me ? me.name : this.myName,
      color: me ? me.color : 'yellow',
      text
    };
    // Show immediately locally
    this.seenStampIds.add(stampId);
    this.audio.playStamp();
    this.board.showStampPopup(payload.senderName, payload.color, payload.text);
    this._sendMessage(payload);
  }

  /* ==================== APPLY STATE & SYNCHRONIZED ANIMATIONS ==================== */
  _applyGameState(state) {
    this.gameState = deepClone(state);
    this.showScreen('game');

    // Clear stale local secret roll if turn moved on
    if (this.localSecretRoll && this.localSecretRoll.turnId !== state.turnId) {
      this.localSecretRoll = null;
    }

    // If Host is waiting for active Guest's reveal, automatically send ACTION_REVEAL
    this._handleAutoRevealIfNeeded(state);

    // Update HUD immediately
    this.$('game-turn-label').textContent = `Turn ${state.turnNumber}`;
    this._renderPlayerBar(state);
    this._renderControlDock(state);

    const anim = state.animData;
    const isNewAnim = anim && anim.eventId && anim.eventId > this.lastAnimEventId;
    if (isNewAnim) {
      this.lastAnimEventId = anim.eventId;
      this._playStateAnimation(state, anim);
    } else if (!this.isAnimating) {
      this.board.renderState(state);
      if (state.phase === 'GAME_OVER') {
        this._handleGameOverUI(state);
      }
    }
  }

  _handleAutoRevealIfNeeded(state) {
    clearInterval(this.revealRetryTimer);
    this.revealRetryTimer = null;

    if (state.phase !== 'REVEAL_WAIT') return;
    const active = state.players[state.turnIndex];
    if (!active || active.id !== this.myClientId) return;
    if (!this.localSecretRoll || this.localSecretRoll.turnId !== state.turnId) return;

    const sendReveal = () => {
      this._sendMessage({
        type: 'ACTION_REVEAL',
        roomId: this.roomId,
        clientId: this.myClientId,
        turnId: state.turnId,
        dieValue: this.localSecretRoll.dieValue,
        rollNonce: this.localSecretRoll.rollNonce
      });
    };

    sendReveal();
    this.revealRetryTimer = setInterval(() => {
      if (this.gameState && this.gameState.phase === 'REVEAL_WAIT' && this.gameState.turnId === state.turnId) {
        sendReveal();
      } else {
        clearInterval(this.revealRetryTimer);
        this.revealRetryTimer = null;
      }
    }, 1500);
  }

  async _playStateAnimation(state, anim) {
    if (anim.type === 'ROLLED') {
      // Other players see a brief cup-shake cue (no die info!)
      if (anim.actorId !== this.myClientId) {
        const actor = state.players.find((p) => p.id === anim.actorId);
        this.audio.playCupShake();
        this.board.showCupShaking(`🎲 ${actor?.name || ''} が筒を振りました…`);
        setTimeout(() => {
          if (this.gameState && this.gameState.phase === 'DECLARE') {
            this.board.hideCupOverlay();
          }
        }, 720);
      }
      this.board.renderState(state);
      return;
    }

    if (anim.type === 'DECLARED') {
      if (anim.actorId !== this.myClientId) this.audio.playDeclare();
      this.board.renderState(state);
      return;
    }

    if (anim.type === 'BELIEVED') {
      if (anim.actorId !== this.myClientId) this.audio.playBelieve();
      this.board.renderState(state);
      return;
    }

    if (anim.type === 'DOUBT_CALLED') {
      this.board.renderState(state);
      this.board.showCupShaking('🫵 ダウト発生！！ 筒を開けます…');
      return;
    }

    if (anim.type === 'BELIEVE_ADVANCE') {
      this.isAnimating = true;
      const preState = { ...state, players: anim.prePlayers };
      const mover = anim.prePlayers.find((p) => p.id === anim.moverId);
      this.board.hideCupOverlay();
      if (mover && anim.moveInfo && anim.moveInfo.moved) {
        this.board.renderState(preState, { hidePlayerBridgeId: mover.id });
        await this.board.animateAdvance(
          mover,
          anim.moveInfo.fromPos,
          anim.moveInfo.steps,
          anim.moveInfo.reachedGoalSlot,
          this.audio
        );
      }
      this.isAnimating = false;
      if (this.gameState) this.board.renderState(this.gameState);
      return;
    }

    if (anim.type === 'DOUBT_REVEAL') {
      this.isAnimating = true;
      const preState = { ...state, players: anim.prePlayers };
      this.board.renderState(preState);

      const roller = anim.prePlayers.find((p) => p.id === anim.rollerId);
      const doubter = anim.prePlayers.find((p) => p.id === anim.doubterId);
      const loser = anim.prePlayers.find((p) => p.id === anim.loserId);
      const winner = anim.prePlayers.find((p) => p.id === anim.winnerId);

      // Step 1: Dramatic Drumroll (1.15s)
      this.audio.playDoubtDrumroll();
      this.board.showCupShaking(`🥁 ${doubter?.name} がダウト！「${anim.declared}」は本当か…！？`);
      await this._sleep(1150);

      // Step 2: Cup Open Reveal! (0.95s)
      this.audio.playCupOpen(!anim.isTruth);
      const dieDisp = anim.actualDie === 'X' ? '×' : String(anim.actualDie);
      const verdictHtml = anim.isTruth
        ? `<span style="color:#86efac">ホントだった！</span>（出目：${dieDisp}）<br>${escapeHtml(doubter?.name)} が谷底へ！`
        : `<span style="color:#fca5a5">ウソ発見！！</span>（宣言：${anim.declared} ／ 出目：${dieDisp}）<br>${escapeHtml(roller?.name)} が谷底へ！`;
      this.board.showCupOpenReveal(anim.actualDie, verdictHtml);
      await this._sleep(1050);
      this.board.hideCupOverlay();

      // Step 3: Falling into the swamp ("チャオチャオ〜！") + Winner advances!
      const hideOpts = {};
      if (anim.fallInfo?.fell) {
        if (anim.fallInfo.origin?.type === 'bridge') {
          hideOpts.hidePlayerBridgeId = loser.id;
        } else if (anim.fallInfo.origin?.type === 'goal') {
          hideOpts.hideGoalSlot = anim.fallInfo.origin.slot;
        }
      }
      this.board.renderState(preState, hideOpts);

      if (loser && anim.fallInfo?.fell) {
        await this.board.animateFall(loser, anim.fallInfo.origin, this.audio);
      }

      if (winner && anim.moveInfo?.moved) {
        // Show post-fall state while hiding the moving winner's pawn
        const midPlayers = deepClone(anim.prePlayers);
        const midLoser = midPlayers.find((p) => p.id === loser.id);
        const postLoser = state.players.find((p) => p.id === loser.id);
        if (midLoser && postLoser) Object.assign(midLoser, postLoser);
        this.board.renderState({ ...state, players: midPlayers }, { hidePlayerBridgeId: winner.id });

        await this.board.animateAdvance(
          winner,
          anim.moveInfo.fromPos,
          anim.moveInfo.steps,
          anim.moveInfo.reachedGoalSlot,
          this.audio
        );
      }

      this.isAnimating = false;
      if (this.gameState) this.board.renderState(this.gameState);
      return;
    }

    if (anim.type === 'GAME_OVER') {
      this.board.hideCupOverlay();
      this.board.renderState(state);
      this._handleGameOverUI(state);
      return;
    }

    this.board.hideCupOverlay();
    this.board.renderState(state);
  }

  /* ==================== HUD RENDERING ==================== */
  _renderPlayerBar(state) {
    const bar = this.$('player-bar');
    bar.innerHTML = '';

    const activeId = state.players[state.turnIndex]?.id;
    const currentDoubterId = state.phase === 'DOUBT' ? state.doubtOrder[state.currentDoubterIndex] : null;

    state.players.forEach((p) => {
      const pal = window.PLAYER_PALETTE[p.color] || window.PLAYER_PALETTE.red;
      const isActive = p.id === activeId && state.phase !== 'GAME_OVER';
      const isDoubter = p.id === currentDoubterId;
      const hasBelieved = state.phase === 'DOUBT' && (state.believedIds || []).includes(p.id);
      const isOutOfBridge = p.bridgePos === null && p.reserve === 0;
      const isBettingOnly = isOutOfBridge && p.goals.length > 0;
      const isSpectator = isOutOfBridge && p.goals.length === 0;

      let chipHtml = '';
      if (isActive) chipHtml = `<span class="p-status-chip">手番</span>`;
      else if (isDoubter) chipHtml = `<span class="p-status-chip doubting">判定中</span>`;
      else if (hasBelieved) chipHtml = `<span class="p-status-chip believed">信じた</span>`;
      else if (isSpectator) chipHtml = `<span class="p-status-chip spectator">観戦</span>`;
      else if (isBettingOnly) chipHtml = `<span class="p-status-chip betting">賭け可</span>`;

      // Remaining reserve dots (0..6)
      let pipsHtml = '';
      for (let i = 0; i < p.reserve; i++) {
        pipsHtml += `<span class="p-mini-pip" style="background:${pal.light}"></span>`;
      }

      const card = document.createElement('div');
      card.className = `p-card${isActive ? ' active-turn' : ''}${isDoubter ? ' is-doubter' : ''}`;
      card.innerHTML = `
        ${chipHtml}
        <div class="p-card-top">
          <span class="p-dot" style="background:${pal.main}"></span>
          <span class="p-name">${escapeHtml(p.name)}${p.id === this.myClientId ? '(自)' : ''}</span>
        </div>
        <div class="p-card-stats">
          <span class="p-goal-badge">👑${p.goals.length}/3</span>
          <span class="p-reserve-dots" title="控えコマ">残${p.reserve} ${pipsHtml}</span>
        </div>
      `;
      bar.appendChild(card);
    });
  }

  _renderControlDock(state) {
    const banner = this.$('phase-banner');
    const panel = this.$('action-panel');
    banner.className = 'phase-banner';
    panel.innerHTML = '';

    const active = state.players[state.turnIndex];
    const isMyTurn = active && active.id === this.myClientId;

    // ---- PHASE: ROLL ----
    if (state.phase === 'ROLL') {
      if (isMyTurn) {
        banner.classList.add('my-turn');
        banner.textContent = '🎲 あなたの番！筒を振って出目をこっそり見よう';
        const btn = document.createElement('button');
        btn.id = 'btn-roll-dice';
        btn.className = 'btn btn-gold btn-lg';
        btn.type = 'button';
        btn.textContent = '🎲 筒を振る';
        btn.addEventListener('click', () => this.onClickRoll());
        panel.appendChild(btn);
      } else {
        banner.textContent = `🎲 ${active?.name} の番です（筒を振るのを待っています…）`;
        panel.innerHTML = `<div class="waiting-box">他のプレイヤーには出目は絶対に見えません👀</div>`;
      }
      return;
    }

    // ---- PHASE: DECLARE ----
    if (state.phase === 'DECLARE') {
      if (isMyTurn) {
        banner.classList.add('my-turn');
        const roll = this.localSecretRoll && this.localSecretRoll.turnId === state.turnId
          ? this.localSecretRoll.dieValue
          : null;
        const isX = roll === 'X';
        banner.textContent = isX
          ? '🤫「×」が出た！バレないように1〜4のウソを宣言しよう！'
          : '🤫 宣言する数字を選ぼう（本当でもウソでもOK！）';

        // Secret peek box (ONLY rendered on active player's phone)
        const peekBar = document.createElement('div');
        peekBar.className = 'peek-bar';
        const badgeClass = this.peekVisible ? (isX ? 'peek-die-badge is-x' : 'peek-die-badge') : 'peek-die-badge masked';
        const badgeChar = this.peekVisible ? (isX ? '×' : String(roll ?? '?')) : '？';
        peekBar.innerHTML = `
          <div class="peek-info">
            <span class="${badgeClass}" id="secret-die-badge">${badgeChar}</span>
            <span>${this.peekVisible ? 'こっそり確認中（あなただけ表示）' : '出目を隠しています'}</span>
          </div>
          <button class="peek-toggle-btn" id="btn-toggle-peek" type="button">${this.peekVisible ? '🙈 隠す' : '👀 覗く'}</button>
        `;
        panel.appendChild(peekBar);
        peekBar.querySelector('#btn-toggle-peek').addEventListener('click', () => {
          this.audio.playPeek();
          this.peekVisible = !this.peekVisible;
          this._renderControlDock(this.gameState);
        });

        // 1 / 2 / 3 / 4 declare buttons
        const grid = document.createElement('div');
        grid.className = 'declare-grid';
        [1, 2, 3, 4].forEach((num) => {
          const isTruthBtn = (!isX && Number(roll) === num);
          const btn = document.createElement('button');
          btn.className = `declare-btn ${isTruthBtn ? 'is-truth' : 'is-bluff'}`;
          btn.dataset.declare = String(num);
          btn.type = 'button';
          btn.innerHTML = `<strong>${num}</strong><span>${isTruthBtn ? 'ホント' : 'ウソ'}</span>`;
          btn.addEventListener('click', () => this.onClickDeclare(num));
          grid.appendChild(btn);
        });
        panel.appendChild(grid);
      } else {
        banner.textContent = `🤫 ${active?.name} が筒を覗き込んでいます…`;
        panel.innerHTML = `<div class="waiting-box">${escapeHtml(active?.name)} が宣言する数字を考えています…</div>`;
      }
      return;
    }

    // ---- PHASE: DOUBT ----
    if (state.phase === 'DOUBT') {
      const currentDoubterId = state.doubtOrder[state.currentDoubterIndex];
      const currentDoubter = state.players.find((p) => p.id === currentDoubterId);
      const isMyDoubt = currentDoubterId === this.myClientId;

      if (isMyDoubt) {
        banner.classList.add('alert');
        banner.textContent = `🗣️ ${active?.name} の宣言は「 ${state.declaredValue} 」！信じる？ウソだ？`;

        // Warn if betting a goal pawn
        const me = state.players.find((p) => p.id === this.myClientId);
        if (me && me.bridgePos === null && me.reserve === 0 && me.goals.length > 0) {
          const maxGoal = Math.max(...me.goals);
          const warn = document.createElement('div');
          warn.className = 'bet-warning';
          warn.textContent = `⚠️ 控え0個！ダウト失敗でゴール駒 ${window.GOAL_CIRCLED[maxGoal]} を1個失います`;
          panel.appendChild(warn);
        }

        const grid = document.createElement('div');
        grid.className = 'doubt-grid';

        const btnBelieve = document.createElement('button');
        btnBelieve.id = 'btn-believe';
        btnBelieve.className = 'btn btn-emerald btn-lg';
        btnBelieve.type = 'button';
        btnBelieve.textContent = '✅ 信じる';
        btnBelieve.addEventListener('click', () => this.onClickDoubtChoice('BELIEVE'));

        const btnDoubt = document.createElement('button');
        btnDoubt.id = 'btn-doubt';
        btnDoubt.className = 'btn btn-danger btn-lg';
        btnDoubt.type = 'button';
        btnDoubt.textContent = '🫵 ウソだ！';
        btnDoubt.addEventListener('click', () => this.onClickDoubtChoice('DOUBT'));

        grid.appendChild(btnBelieve);
        grid.appendChild(btnDoubt);
        panel.appendChild(grid);
      } else {
        banner.textContent = `🗣️ ${active?.name} が「 ${state.declaredValue} 」と宣言！→ ${currentDoubter?.name} が判定中…`;
        const chips = state.doubtOrder.map((pid, idx) => {
          const p = state.players.find((pl) => pl.id === pid);
          let cls = 'dp-chip';
          let icon = '⏳';
          if (idx < state.currentDoubterIndex) { cls += ' done'; icon = '✅'; }
          else if (idx === state.currentDoubterIndex) { cls += ' current'; icon = '🤔'; }
          return `<span class="${cls}">${icon} ${escapeHtml(p?.name)}</span>`;
        }).join('');
        panel.innerHTML = `
          <div class="waiting-box">
            <div>時計回り順にダウト判定中…</div>
            <div class="doubt-progress-row">${chips}</div>
          </div>
        `;
      }
      return;
    }

    // ---- PHASE: REVEAL_WAIT / RESOLVING / ADVANCING ----
    if (state.phase === 'REVEAL_WAIT' || state.phase === 'RESOLVING') {
      banner.classList.add('alert');
      banner.textContent = '🥁 ダウト発生！筒をオープンして本物の出目をチェック！';
      panel.innerHTML = `<div class="waiting-box">運命の瞬間… チャオチャオ〜！？</div>`;
      return;
    }

    if (state.phase === 'ADVANCING') {
      banner.textContent = `👣 全員が信じた！${active?.name} が ${state.declaredValue} 歩前進！`;
      panel.innerHTML = `<div class="waiting-box">出目は秘密のまま進みます…！</div>`;
      return;
    }

    if (state.phase === 'GAME_OVER') {
      banner.classList.add('my-turn');
      banner.textContent = '🏆 ゲーム終了！';
      const btn = document.createElement('button');
      btn.className = 'btn btn-gold btn-md';
      btn.type = 'button';
      btn.textContent = '👑 リザルトを見る';
      btn.addEventListener('click', () => this.openModal('modal-result'));
      panel.appendChild(btn);
    }
  }

  /* ==================== GAME OVER & MATCH HISTORY ==================== */
  _handleGameOverUI(state) {
    if (!state.result) return;
    const res = state.result;

    // Play fanfare & persist history once per matchId
    if (!this.savedMatchIds.has(res.matchId)) {
      this.savedMatchIds.add(res.matchId);
      this.audio.playVictory();
      this._saveMatchRecord(res);
    }

    // Populate Result Modal
    this.$('result-title').textContent = res.isDraw ? '引き分け！' : `👑 ${res.winners.join('・')} の優勝！`;
    this.$('result-subtitle').textContent = res.reason === 'THREE_GOALS'
      ? '探検家コマを3個ゴールさせて即勝利！'
      : '全員のコマが尽きたためゴール数・合計点で決着！';

    const wrap = this.$('result-table-wrap');
    wrap.innerHTML = '';
    res.rankings.forEach((r) => {
      const pal = window.PLAYER_PALETTE[r.color] || window.PLAYER_PALETTE.red;
      const slotBadges = (r.goalSlots || []).map((s) => window.GOAL_CIRCLED[s] || s).join('') || 'なし';
      const div = document.createElement('div');
      div.className = `result-row-card${r.isWinner ? ' winner' : ''}`;
      div.innerHTML = `
        <div class="result-rank">${r.rank === 1 ? '👑' : `${r.rank}位`}</div>
        <div class="member-color-dot" style="background:${pal.main};width:24px;height:24px;font-size:11px">${pal.label}</div>
        <div class="result-player-meta">
          <div class="result-player-name">${escapeHtml(r.name)}</div>
          <div class="result-player-stats">
            ゴール: <strong>${r.goals}個</strong>(${slotBadges} / 計${r.goalPoints}点) ・ 落下:${r.fallen} ・ ダウト成功:${r.doubtWins}
          </div>
        </div>
      `;
      wrap.appendChild(div);
    });

    if (this.role === 'host') {
      this.$('btn-rematch').classList.remove('hidden');
      this.$('result-guest-wait').classList.add('hidden');
    } else {
      this.$('btn-rematch').classList.add('hidden');
      this.$('result-guest-wait').classList.remove('hidden');
    }

    this.openModal('modal-result');
  }

  _loadLocalHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  _saveLocalHistory(list) {
    const trimmed = list.slice(0, MAX_HISTORY_COUNT);
    try {
      localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(trimmed));
    } catch (_) {}
    return trimmed;
  }

  _mergeHistory(primaryList, secondaryList) {
    const map = new Map();
    [...primaryList, ...secondaryList].forEach((m) => {
      if (m && m.matchId && !map.has(m.matchId)) {
        map.set(m.matchId, m);
      }
    });
    const merged = Array.from(map.values());
    merged.sort((a, b) => String(b.playedAt || '').localeCompare(String(a.playedAt || '')));
    return merged.slice(0, MAX_HISTORY_COUNT);
  }

  async _saveMatchRecord(res) {
    const record = {
      matchId: res.matchId,
      playedAt: res.playedAt,
      playerCount: res.playerCount,
      isDraw: Boolean(res.isDraw),
      winnerLabel: res.isDraw ? `引き分け (${res.winners.join('・')})` : `👑 ${res.winners.join('・')}`,
      winners: res.winners,
      results: res.rankings.map((r) => ({
        rank: r.rank,
        name: r.name,
        color: r.color,
        goals: r.goals,
        goalPoints: r.goalPoints,
        fallen: r.fallen,
        doubtWins: r.doubtWins,
        isWinner: r.isWinner
      }))
    };

    // Always save locally so offline / unset URL works seamlessly
    const local = this._loadLocalHistory();
    const updated = this._mergeHistory([record], local);
    this._saveLocalHistory(updated);

    // Host device posts ONCE to Google Apps Script (if configured)
    if (this.role === 'host' && HISTORY_API_URL) {
      try {
        await fetch(HISTORY_API_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          body: JSON.stringify(record)
        });
      } catch (_) {
        // Local record already safely stored
      }
    }
  }

  openHistoryModal() {
    this.openModal('modal-history');
    this.refreshHistory(false);
  }

  async refreshHistory(showNotice = false) {
    const badge = this.$('history-sync-status');
    let matches = this._loadLocalHistory();
    this._renderHistoryContent(matches);

    if (!HISTORY_API_URL) {
      badge.textContent = `ローカル保存（${matches.length}戦）`;
      if (showNotice) this.showToast('戦歴を更新しました');
      return;
    }

    badge.textContent = 'クラウド同期中…';
    try {
      const resp = await fetch(HISTORY_API_URL, { method: 'GET' });
      const data = await resp.json();
      const remoteList = Array.isArray(data) ? data : (Array.isArray(data.matches) ? data.matches : []);
      matches = this._mergeHistory(remoteList, matches);
      this._saveLocalHistory(matches);
      this._renderHistoryContent(matches);
      badge.textContent = `クラウド共有（${matches.length}戦）`;
      if (showNotice) this.showToast('最新の戦歴を取得しました');
    } catch (_) {
      badge.textContent = `ローカル表示（${matches.length}戦）`;
      if (showNotice) this.showToast('クラウド取得に失敗したためローカル戦歴を表示しています', true);
    }
  }

  _renderHistoryContent(matches) {
    const standingsEl = this.$('history-standings');
    const matchesEl = this.$('history-matches');

    if (!matches || matches.length === 0) {
      standingsEl.innerHTML = '';
      matchesEl.innerHTML = `<div class="history-empty">まだ対戦戦歴がありません。<br>対戦が終わると自動で記録されます！</div>`;
      return;
    }

    // 1. Aggregate player standings
    const statsMap = new Map();
    matches.forEach((m) => {
      (m.results || []).forEach((r) => {
        if (!statsMap.has(r.name)) {
          statsMap.set(r.name, { name: r.name, wins: 0, losses: 0, draws: 0, doubtWins: 0, goals: 0 });
        }
        const s = statsMap.get(r.name);
        if (m.isDraw && r.isWinner) s.draws += 1;
        else if (r.isWinner) s.wins += 1;
        else s.losses += 1;
        s.doubtWins += Number(r.doubtWins || 0);
        s.goals += Number(r.goals || 0);
      });
    });

    const standings = Array.from(statsMap.values()).sort((a, b) => {
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (b.doubtWins !== a.doubtWins) return b.doubtWins - a.doubtWins;
      return b.goals - a.goals;
    });

    standingsEl.innerHTML = `
      <div class="history-section-title">🏆 プレイヤー別通算成績</div>
      <table class="standings-table">
        <thead>
          <tr>
            <th>なまえ</th>
            <th>戦績</th>
            <th>ダウト成功</th>
            <th>総ゴール</th>
          </tr>
        </thead>
        <tbody>
          ${standings.map((s) => `
            <tr>
              <td>${escapeHtml(s.name)}</td>
              <td><strong>${s.wins}勝</strong>${s.losses}敗${s.draws > 0 ? `${s.draws}分` : ''}</td>
              <td>${s.doubtWins}回</td>
              <td>${s.goals}個</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;

    // 2. Render up to 100 latest match cards
    matchesEl.innerHTML = `
      <div class="history-section-title">📜 直近の対戦履歴（最大100戦）</div>
      ${matches.slice(0, MAX_HISTORY_COUNT).map((m) => `
        <div class="match-card">
          <div class="match-card-head">
            <span>📅 ${escapeHtml(m.playedAt)}</span>
            <span>${m.playerCount || (m.results?.length ?? 0)}人戦</span>
          </div>
          <div class="match-winner-line">${escapeHtml(m.winnerLabel || `👑 ${(m.winners || []).join('・')}`)}</div>
          <div class="match-rows">
            ${(m.results || []).map((r) => `
              <div class="match-row">
                <span>${r.rank === 1 ? '👑' : `${r.rank}位`} <strong>${escapeHtml(r.name)}</strong></span>
                <span>G:${r.goals}(${r.goalPoints}点) / 落:${r.fallen} / ダ:${r.doubtWins}</span>
              </div>
            `).join('')}
          </div>
        </div>
      `).join('')}
    `;
  }

  _sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.ciaoApp = new CiaoCiaoApp();
});

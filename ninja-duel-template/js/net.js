(function (global) {
  const StreetArena = (global.StreetArena = global.StreetArena || {});

  /**
   * WebSocket 联机对战客户端管理器
   * 采用「房主(1P)权威计算 + 客机(2P)输入上报 + 状态平滑同步」模式
   */
  class NetworkManager {
    constructor(callbacks) {
      this.callbacks = callbacks || {};
      this.ws = null;
      this.connected = false;
      this.role = null; // "p1" (房主) | "p2" (客机)
      this.roomCode = null;
      this.inMatch = false;
      this.pingMs = 0;

      this._pingTimer = null;
      this._pendingAction = null;

      // 客机发出的事件递增计数（确保点按攻击/技能/脱身/道具/宠物绝不漏帧）
      this.localCounters = {
        attack: 0,
        skill1: 0,
        skill2: 0,
        ultimate: 0,
        escape: 0,
        item: 0,
        pet: 0,
      };
      this._lastGuestInputSentAt = 0;
      this._lastGuestMoveX = 0;
      this._lastGuestMoveY = 0;

      // 房主端缓存的客机远端指令状态
      this.remoteInputState = {
        moveX: 0,
        moveY: 0,
        counters: { attack: 0, skill1: 0, skill2: 0, ultimate: 0, escape: 0, item: 0, pet: 0 },
      };
      this.consumedRemoteCounters = {
        attack: 0,
        skill1: 0,
        skill2: 0,
        ultimate: 0,
        escape: 0,
        item: 0,
        pet: 0,
      };
      this.remoteBuffers = {
        attack: 0,
        skill1: 0,
        skill2: 0,
        ultimate: 0,
        item: 0,
        pet: 0,
      };
      this.remoteEscapeTriggered = false;
    }

    getDefaultServerUrl() {
      if (window.location.protocol === "http:" || window.location.protocol === "https:") {
        const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
        return `${wsProto}//${window.location.host}`;
      }
      return "ws://localhost:3000";
    }

    resetMatchCounters() {
      for (const k of Object.keys(this.localCounters)) {
        this.localCounters[k] = 0;
        this.remoteInputState.counters[k] = 0;
        this.consumedRemoteCounters[k] = 0;
      }
      for (const k of Object.keys(this.remoteBuffers)) {
        this.remoteBuffers[k] = 0;
      }
      this.remoteInputState.moveX = 0;
      this.remoteInputState.moveY = 0;
      this.remoteEscapeTriggered = false;
    }

    connectAndRun(url, afterConnectFn) {
      this._pendingAction = afterConnectFn || null;
      if (this.ws && this.connected && this.ws.url.replace(/\/$/, "") === url.replace(/\/$/, "")) {
        if (this._pendingAction) {
          const fn = this._pendingAction;
          this._pendingAction = null;
          fn();
        }
        return;
      }

      this.disconnect(false);
      this._notifyStatus("正在连接联机服务器...");

      let ws;
      try {
        ws = new WebSocket(url);
      } catch (err) {
        this._notifyError("服务器地址格式无效，请检查 ws:// 地址");
        return;
      }

      this.ws = ws;
      ws.onopen = () => {
        this.connected = true;
        this._startPingLoop();
        this._notifyStatus("已连接服务器");
        if (this._pendingAction) {
          const fn = this._pendingAction;
          this._pendingAction = null;
          fn();
        }
      };

      ws.onmessage = (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch (_) {
          return;
        }
        this._handleMessage(msg);
      };

      ws.onerror = () => {
        this._notifyError("无法连接联机服务器，请先运行 node server.js 或确认局域网 IP");
      };

      ws.onclose = () => {
        const wasInMatch = this.inMatch;
        this.connected = false;
        this.inMatch = false;
        this.roomCode = null;
        this.role = null;
        this._stopPingLoop();
        if (wasInMatch && this.callbacks.onDisconnectInMatch) {
          this.callbacks.onDisconnectInMatch("与服务器断开连接");
        }
      };
    }

    disconnect(notify = false) {
      this._stopPingLoop();
      if (this.ws) {
        try {
          this.ws.onclose = null;
          this.ws.close();
        } catch (_) {}
      }
      this.ws = null;
      this.connected = false;
      this.inMatch = false;
      this.roomCode = null;
      this.role = null;
      if (notify) this._notifyStatus("已断开连接");
    }

    send(obj) {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      this.ws.send(JSON.stringify(obj));
    }

    createRoom(url, loadout) {
      this.connectAndRun(url, () => {
        this.send({ type: "create_room", ...(loadout || {}) });
      });
    }

    joinRoom(url, code, loadout) {
      const cleaned = String(code || "").trim();
      if (!cleaned) {
        this._notifyError("请输入 4 位房间号");
        return;
      }
      this.connectAndRun(url, () => {
        this.send({ type: "join_room", code: cleaned, ...(loadout || {}) });
      });
    }

    quickMatch(url, loadout) {
      this.connectAndRun(url, () => {
        this.send({ type: "quick_match", ...(loadout || {}) });
      });
    }

    leaveRoom() {
      if (this.connected) {
        this.send({ type: "leave_room" });
      }
      this.inMatch = false;
      this.roomCode = null;
      this.role = null;
    }

    requestRematch() {
      if (this.inMatch) {
        this.send({ type: "rematch_request" });
      }
    }

    /**
     * 客机(2P)调用：将本地键盘/触控指令发给房主(1P)
     */
    pushGuestCommands(cmd, nowMs) {
      if (!this.inMatch || this.role !== "p2") return;

      let triggered = false;
      if (cmd.attack) {
        this.localCounters.attack += 1;
        cmd.consume("attack");
        triggered = true;
      }
      if (cmd.skill1) {
        this.localCounters.skill1 += 1;
        cmd.consume("skill1");
        triggered = true;
      }
      if (cmd.skill2) {
        this.localCounters.skill2 += 1;
        cmd.consume("skill2");
        triggered = true;
      }
      if (cmd.ultimate) {
        this.localCounters.ultimate += 1;
        cmd.consume("ultimate");
        triggered = true;
      }
      if (cmd.escape) {
        this.localCounters.escape += 1;
        triggered = true;
      }
      if (cmd.item) {
        this.localCounters.item += 1;
        cmd.consume("item");
        triggered = true;
      }
      if (cmd.pet) {
        this.localCounters.pet += 1;
        cmd.consume("pet");
        triggered = true;
      }

      const mx = Math.round(cmd.moveX * 100) / 100;
      const my = Math.round(cmd.moveY * 100) / 100;
      const movedChanged =
        Math.abs(mx - this._lastGuestMoveX) > 0.04 ||
        Math.abs(my - this._lastGuestMoveY) > 0.04;

      if (triggered || movedChanged || nowMs - this._lastGuestInputSentAt >= 50) {
        this._lastGuestInputSentAt = nowMs;
        this._lastGuestMoveX = mx;
        this._lastGuestMoveY = my;
        this.send({
          type: "guest_input",
          mx,
          my,
          c: { ...this.localCounters },
        });
      }
    }

    /**
     * 房主(1P)每帧调用：读取远端 2P 指令对象
     */
    updateRemoteBuffers(dt) {
      for (const k of Object.keys(this.remoteBuffers)) {
        if (this.remoteBuffers[k] > 0) {
          this.remoteBuffers[k] = Math.max(0, this.remoteBuffers[k] - dt);
        }
      }
    }

    getRemoteGuestCommands() {
      const escapeFlag = this.remoteEscapeTriggered;
      this.remoteEscapeTriggered = false;
      return {
        moveX: this.remoteInputState.moveX,
        moveY: this.remoteInputState.moveY,
        attack: this.remoteBuffers.attack > 0,
        skill1: this.remoteBuffers.skill1 > 0,
        skill2: this.remoteBuffers.skill2 > 0,
        ultimate: this.remoteBuffers.ultimate > 0,
        escape: escapeFlag,
        item: this.remoteBuffers.item > 0,
        pet: this.remoteBuffers.pet > 0,
        consume: (action) => {
          if (action in this.remoteBuffers) {
            this.remoteBuffers[action] = 0;
          }
        },
      };
    }

    sendStateSync(snapshot) {
      if (!this.inMatch || this.role !== "p1") return;
      this.send({ type: "state_sync", s: snapshot });
    }

    sendFxEvent(eventData) {
      if (!this.inMatch || this.role !== "p1") return;
      this.send({ type: "fx_event", e: eventData });
    }

    _handleMessage(msg) {
      switch (msg.type) {
        case "pong":
          this.pingMs = Math.max(1, Math.round(performance.now() - msg.t));
          break;
        case "room_created":
          this.roomCode = msg.code;
          this.role = msg.role;
          this.inMatch = false;
          if (this.callbacks.onRoomCreated) this.callbacks.onRoomCreated(msg.code);
          break;
        case "match_ready":
          this.roomCode = msg.code;
          this.role = msg.role;
          this.inMatch = true;
          this.resetMatchCounters();
          if (this.callbacks.onMatchReady) {
            this.callbacks.onMatchReady(msg);
          }
          break;
        case "peer_left":
          this.inMatch = false;
          this.roomCode = null;
          this.role = null;
          if (this.callbacks.onPeerLeft) {
            this.callbacks.onPeerLeft(msg.reason || "对手已退出");
          }
          break;
        case "error":
          this._notifyError(msg.message || "联机出错");
          break;
        case "guest_input":
          this._ingestGuestInput(msg);
          break;
        case "state_sync":
          if (this.callbacks.onStateSync) this.callbacks.onStateSync(msg.s);
          break;
        case "fx_event":
          if (this.callbacks.onFxEvent) this.callbacks.onFxEvent(msg.e);
          break;
        case "rematch_request":
          if (this.callbacks.onRematchRequest) this.callbacks.onRematchRequest();
          break;
        default:
          break;
      }
    }

    _ingestGuestInput(msg) {
      this.remoteInputState.moveX = msg.mx || 0;
      this.remoteInputState.moveY = msg.my || 0;
      const c = msg.c || {};
      const actions = ["attack", "skill1", "skill2", "ultimate", "item", "pet"];
      for (const act of actions) {
        if ((c[act] || 0) > this.consumedRemoteCounters[act]) {
          this.consumedRemoteCounters[act] = c[act];
          this.remoteBuffers[act] = 0.16;
        }
      }
      if ((c.escape || 0) > this.consumedRemoteCounters.escape) {
        this.consumedRemoteCounters.escape = c.escape;
        this.remoteEscapeTriggered = true;
      }
    }

    _startPingLoop() {
      this._stopPingLoop();
      this._pingTimer = setInterval(() => {
        if (this.connected) {
          this.send({ type: "ping", t: performance.now() });
        }
      }, 2000);
    }

    _stopPingLoop() {
      if (this._pingTimer) {
        clearInterval(this._pingTimer);
        this._pingTimer = null;
      }
    }

    _notifyStatus(text) {
      if (this.callbacks.onStatus) this.callbacks.onStatus(text);
    }

    _notifyError(text) {
      if (this.callbacks.onError) this.callbacks.onError(text);
    }
  }

  StreetArena.NetworkManager = NetworkManager;
})(window);

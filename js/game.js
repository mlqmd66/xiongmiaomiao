(function (global) {
  const NinjaGame = (global.NinjaGame = global.NinjaGame || {});

  /**
   * 3D 判定框相交检测（X 区间 + Y 纵深厚度 + Z 高度区间）
   */
  function boxesIntersect25D(hitbox, hurtbox) {
    const overlapX = hitbox.x1 <= hurtbox.x2 && hitbox.x2 >= hurtbox.x1;
    if (!overlapX) return false;

    const overlapY = Math.abs(hitbox.y - hurtbox.y) <= hitbox.depthY + hurtbox.depthY;
    if (!overlapY) return false;

    const overlapZ = hitbox.minZ <= hurtbox.maxZ && hitbox.maxZ >= hurtbox.minZ;
    return overlapZ;
  }

  /**
   * 合并多路输入（例如 键盘 + 移动端触控，或客机双键位 + 触控）
   */
  function mergeCommands(...cmds) {
    let moveX = 0;
    let moveY = 0;
    let attack = false;
    let skill1 = false;
    let skill2 = false;
    let ultimate = false;
    let sub = false;
    let scroll = false;
    let summon = false;

    for (const c of cmds) {
      if (!c) continue;
      if (Math.abs(c.moveX) > Math.abs(moveX)) moveX = c.moveX;
      if (Math.abs(c.moveY) > Math.abs(moveY)) moveY = c.moveY;
      if (c.attack) attack = true;
      if (c.skill1) skill1 = true;
      if (c.skill2) skill2 = true;
      if (c.ultimate) ultimate = true;
      if (c.sub) sub = true;
      if (c.scroll) scroll = true;
      if (c.summon) summon = true;
    }

    return {
      moveX,
      moveY,
      attack,
      skill1,
      skill2,
      ultimate,
      sub,
      scroll,
      summon,
      consume: (action) => {
        for (const c of cmds) {
          if (c && c.consume) c.consume(action);
        }
      },
    };
  }

  class Game {
    constructor() {
      this.canvas = document.getElementById("gameCanvas");
      this.renderer = new NinjaGame.Renderer(this.canvas);
      this.input = new NinjaGame.InputManager();
      this.touch = new NinjaGame.TouchController();
      this.effects = new NinjaGame.EffectsManager();
      this.ai = new NinjaGame.FighterAI();

      this.mode = "ai"; // ai | pvp | training | online
      this.onCover = true;
      this.onCharSelect = false;
      this.onLoadoutSelect = false;
      this.pendingMode = "ai";
      this.selectedP1Char = "wind_blade";
      this.selectedP2Char = "flame_thunder";
      this.selectedP1Scroll = "lightning_strike";
      this.selectedP2Scroll = "super_armor";
      this.selectedP1Summons = ["gamakichi", "ninja_hounds", "blue_snake"];
      this.selectedP2Summons = ["salamander", "gamakichi", "ninja_hounds"];
      this.activePickSlot = "p1";

      this.showHitboxes = false;
      this.paused = false;
      this.roundOver = false;
      this.roundResult = null;
      this.timeLeft = NinjaGame.CONFIG.combat.roundDuration;
      this.countdownTimer = 0;
      this.fightBannerTimer = 0;

      this.hitstopTimer = 0;
      this.cutInFreezeTimer = 0;
      this.projectiles = [];
      this.coverParticles = [];
      this.syncBroadcastTimer = 0;

      const arena = NinjaGame.CONFIG.arena;
      const centerX = (arena.xMin + arena.xMax) * 0.5;
      const midY = (arena.yMin + arena.yMax) * 0.5;
      const spawnOffset = arena.spawnOffsetX || 210;
      this.p1 = new NinjaGame.Fighter("p1", NinjaGame.CHARACTERS.wind_blade, centerX - spawnOffset, midY, 1);
      this.p2 = new NinjaGame.Fighter("p2", NinjaGame.CHARACTERS.flame_thunder, centerX + spawnOffset, midY, -1);
      this.fighters = [this.p1, this.p2];

      // 摄影机状态（锁定角色居中 + 严格限制在地图范围内不露黑边）
      this.camera = {
        x: 0,
        y: 0,
        zoom: NinjaGame.CONFIG.camera.zoom,
      };

      this._cacheHudDom();
      this._buildCharSelectRoster();
      this._buildLoadoutOptions();
      this._initNetwork();
      this._initCoverParticles();
      this._bindUiEvents();
      this._syncTouchButtonState();
      this.resetRound();
      this.showCover();

      this.lastTimestamp = 0;
      this.accumulator = 0;
      this.fixedDt = 1 / 60;
      this._loop = this._loop.bind(this);
      requestAnimationFrame(this._loop);
    }

    _cacheHudDom() {
      this.dom = {
        stageContainer: document.querySelector(".stage-container"),
        modeSelect: document.getElementById("modeSelect"),
        modeLabel: document.getElementById("modeLabel"),
        timerValue: document.getElementById("timerValue"),
        onlineBadge: document.getElementById("onlineBadge"),
        btnOnlineLobby: document.getElementById("btnOnlineLobby"),
        btnCharSelect: document.getElementById("btnCharSelect"),
        btnToggleTouch: document.getElementById("btnToggleTouch"),
        btnBackToCover: document.getElementById("btnBackToCover"),
        btnToggleHitbox: document.getElementById("btnToggleHitbox"),
        btnPause: document.getElementById("btnPause"),
        btnRestart: document.getElementById("btnRestart"),

        coverScreen: document.getElementById("coverScreen"),
        coverFxCanvas: document.getElementById("coverFxCanvas"),
        coverStartBtns: Array.from(document.querySelectorAll("[data-start-mode]")),
        btnCoverOnline: document.getElementById("btnCoverOnline"),

        charSelectScreen: document.getElementById("charSelectScreen"),
        csModePill: document.getElementById("csModePill"),
        csSlotTabs: document.getElementById("csSlotTabs"),
        csTabBtns: Array.from(document.querySelectorAll("[data-cs-slot]")),
        csPreviewP1: document.getElementById("csPreviewP1"),
        csPreviewP2: document.getElementById("csPreviewP2"),
        csP1Badge: document.getElementById("csP1Badge"),
        csP1Name: document.getElementById("csP1Name"),
        csP1Tag: document.getElementById("csP1Tag"),
        csP1Stats: document.getElementById("csP1Stats"),
        csP1Skills: document.getElementById("csP1Skills"),
        csP2SlotLabel: document.getElementById("csP2SlotLabel"),
        csP2Badge: document.getElementById("csP2Badge"),
        csP2Name: document.getElementById("csP2Name"),
        csP2Tag: document.getElementById("csP2Tag"),
        csP2Stats: document.getElementById("csP2Stats"),
        csP2Skills: document.getElementById("csP2Skills"),
        charRosterGrid: document.getElementById("charRosterGrid"),
        btnCsBack: document.getElementById("btnCsBack"),
        btnCsRandom: document.getElementById("btnCsRandom"),
        btnCsConfirm: document.getElementById("btnCsConfirm"),

        loadoutScreen: document.getElementById("loadoutScreen"),
        loModePill: document.getElementById("loModePill"),
        loSlotTabs: document.getElementById("loSlotTabs"),
        loTabBtns: Array.from(document.querySelectorAll("[data-lo-slot]")),
        loSummaryP1: document.getElementById("loSummaryP1"),
        loSummaryP2: document.getElementById("loSummaryP2"),
        scrollOptionGrid: document.getElementById("scrollOptionGrid"),
        summonOptionGrid: document.getElementById("summonOptionGrid"),
        summonOrderSlots: document.getElementById("summonOrderSlots"),
        btnLoBack: document.getElementById("btnLoBack"),
        btnLoRandom: document.getElementById("btnLoRandom"),
        btnLoConfirm: document.getElementById("btnLoConfirm"),

        onlineModal: document.getElementById("onlineModal"),
        serverUrlInput: document.getElementById("serverUrlInput"),
        onlineLobbyActions: document.getElementById("onlineLobbyActions"),
        onlineWaitingBox: document.getElementById("onlineWaitingBox"),
        roomCodeDisplay: document.getElementById("roomCodeDisplay"),
        roomCodeInput: document.getElementById("roomCodeInput"),
        onlineStatusMsg: document.getElementById("onlineStatusMsg"),
        btnQuickMatch: document.getElementById("btnQuickMatch"),
        btnCreateRoom: document.getElementById("btnCreateRoom"),
        btnJoinRoom: document.getElementById("btnJoinRoom"),
        btnCancelRoom: document.getElementById("btnCancelRoom"),
        btnCloseOnline: document.getElementById("btnCloseOnline"),

        overlay: document.getElementById("gameOverlay"),
        overlaySubtitle: document.getElementById("overlaySubtitle"),
        overlayTitle: document.getElementById("overlayTitle"),
        overlayDesc: document.getElementById("overlayDesc"),
        btnOverlayResume: document.getElementById("btnOverlayResume"),
        btnOverlayRestart: document.getElementById("btnOverlayRestart"),
        btnOverlayCharSelect: document.getElementById("btnOverlayCharSelect"),
        btnOverlayCover: document.getElementById("btnOverlayCover"),
        p1: this._cachePlayerDom("p1"),
        p2: this._cachePlayerDom("p2"),
      };
    }

    _cachePlayerDom(prefix) {
      return {
        name: document.getElementById(`${prefix}Name`),
        portrait: document.getElementById(`${prefix}Portrait`),
        hpFill: document.getElementById(`${prefix}HpFill`),
        hpTrail: document.getElementById(`${prefix}HpTrail`),
        hpText: document.getElementById(`${prefix}HpText`),
        chakraOrbs: Array.from(document.querySelectorAll(`#${prefix}ChakraOrbs .orb`)),
        combo: document.getElementById(`${prefix}Combo`),
        subBadge: document.getElementById(`${prefix}SubBadge`),
        skill1Name: document.getElementById(`${prefix}Skill1Name`),
        skill1Mask: document.getElementById(`${prefix}Skill1Mask`),
        skill2Name: document.getElementById(`${prefix}Skill2Name`),
        skill2Mask: document.getElementById(`${prefix}Skill2Mask`),
        ultSlot: document.getElementById(`${prefix}UltSlot`),
        ultName: document.getElementById(`${prefix}UltName`),
        ultMask: document.getElementById(`${prefix}UltMask`),
        subMask: document.getElementById(`${prefix}SubMask`),
        scrollName: document.getElementById(`${prefix}ScrollName`),
        scrollMask: document.getElementById(`${prefix}ScrollMask`),
        summonName: document.getElementById(`${prefix}SummonName`),
        summonMask: document.getElementById(`${prefix}SummonMask`),
        summonCharges: document.getElementById(`${prefix}SummonCharges`),
      };
    }

    _initNetwork() {
      this.net = new NinjaGame.NetworkManager({
        onStatus: (text) => this._setOnlineStatus(text, false),
        onError: (text) => this._setOnlineStatus(text, true),
        onRoomCreated: (code) => {
          this.dom.roomCodeDisplay.textContent = code;
          this.dom.onlineLobbyActions.classList.add("hidden");
          this.dom.onlineWaitingBox.classList.remove("hidden");
          this._setOnlineStatus(`房间 ${code} 已创建，等待 2P 对手加入...`, false);
        },
        onMatchReady: (info) => {
          const role = info.role;
          this.closeOnlineModal();
          this.onCover = false;
          this.onCharSelect = false;
          this.onLoadoutSelect = false;
          this.dom.coverScreen.classList.add("hidden");
          this.dom.charSelectScreen.classList.add("hidden");
          this.dom.loadoutScreen.classList.add("hidden");
          this.mode = "online";
          this.applyCharacters(
            info.p1Char || "wind_blade",
            info.p2Char || "flame_thunder",
            info.p1Scroll || "lightning_strike",
            info.p2Scroll || "lightning_strike",
            info.p1Summons || ["gamakichi", "ninja_hounds", "blue_snake"],
            info.p2Summons || ["salamander", "gamakichi", "ninja_hounds"]
          );
          this.resetRound();
          this._updateOnlineBadge();

          // 房主将特效事件实时同步给客机
          this.effects.onEmit =
            role === "p1" ? (ev) => this.net.sendFxEvent(ev) : null;

          const arena = NinjaGame.CONFIG.arena;
          const myChar = role === "p1" ? this.p1.config.name : this.p2.config.name;
          const roleHint = role === "p1" ? `你是 1P (${myChar})` : `你是 2P (${myChar})`;
          this.effects.spawnFloatingText(
            (arena.xMin + arena.xMax) * 0.5,
            (arena.yMin + arena.yMax) * 0.5,
            60,
            `联机匹配成功！${roleHint}`,
            "#6ee7b7",
            1.08
          );
        },
        onStateSync: (snapshot) => {
          if (this.mode === "online" && this.net.role === "p2") {
            this._applyOnlineSnapshot(snapshot);
          }
        },
        onFxEvent: (ev) => {
          if (this.mode === "online" && this.net.role === "p2") {
            this.effects.replayEvent(ev);
          }
        },
        onRematchRequest: () => {
          if (this.mode === "online") {
            this.resetRound();
          }
        },
        onPeerLeft: (reason) => {
          this._handleOnlineExit(reason || "对手已离开房间");
        },
        onDisconnectInMatch: (reason) => {
          this._handleOnlineExit(reason || "联机连接已断开");
        },
      });

      this.dom.serverUrlInput.value = this.net.getDefaultServerUrl();
    }

    _handleOnlineExit(reason) {
      this.effects.onEmit = null;
      this.roundOver = true;
      this._updateOnlineBadge();
      this._showOverlay("ONLINE DISCONNECTED", "联机结束", reason, false);
    }

    _setOnlineStatus(text, isError) {
      this.dom.onlineStatusMsg.textContent = text;
      this.dom.onlineStatusMsg.classList.toggle("error", !!isError);
    }

    openOnlineModal() {
      this.dom.onlineLobbyActions.classList.remove("hidden");
      this.dom.onlineWaitingBox.classList.add("hidden");
      this._setOnlineStatus(
        "提示：电脑运行 node server.js 后，手机连同一 Wi-Fi 打开局域网地址即可 1v1 联机！",
        false
      );
      this.dom.onlineModal.classList.remove("hidden");
    }

    closeOnlineModal() {
      this.dom.onlineModal.classList.add("hidden");
    }

    _updateOnlineBadge() {
      if (this.mode === "online" && this.net.inMatch) {
        const roleTag = this.net.role === "p1" ? "1P房主" : "2P客机";
        this.dom.onlineBadge.textContent = `房间 ${this.net.roomCode} · ${roleTag} · ${this.net.pingMs}ms`;
        this.dom.onlineBadge.classList.remove("hidden");
      } else {
        this.dom.onlineBadge.classList.add("hidden");
      }
    }

    _bindUiEvents() {
      this.dom.modeSelect.addEventListener("change", (e) => {
        if (this.mode === "online") {
          this.net.leaveRoom();
          this.effects.onEmit = null;
        }
        this.mode = e.target.value;
        this._updateOnlineBadge();
        if (this.onCover) {
          this.startFromCover(this.mode);
        } else {
          this.resetRound();
        }
        e.target.blur();
      });

      this.dom.btnOnlineLobby.addEventListener("click", () => {
        this.openCharSelect("online");
        this.dom.btnOnlineLobby.blur();
      });

      this.dom.btnCharSelect.addEventListener("click", () => {
        this.openCharSelect(this.mode === "online" ? "ai" : this.mode);
        this.dom.btnCharSelect.blur();
      });

      this.dom.btnCoverOnline.addEventListener("click", () => {
        this.openCharSelect("online");
        this.dom.btnCoverOnline.blur();
      });

      this.dom.csTabBtns.forEach((tab) => {
        tab.addEventListener("click", () => {
          this.activePickSlot = tab.getAttribute("data-cs-slot") || "p1";
          this._refreshCharSelectUi();
        });
      });

      this.dom.btnCsBack.addEventListener("click", () => {
        this.showCover();
      });

      this.dom.btnCsRandom.addEventListener("click", () => {
        const list = NinjaGame.CHARACTER_LIST;
        const pick = list[Math.floor(Math.random() * list.length)];
        this.selectedP2Char = pick.id;
        this._refreshCharSelectUi();
      });

      this.dom.btnCsConfirm.addEventListener("click", () => {
        this.openLoadoutSelect();
      });

      this.dom.loTabBtns.forEach((tab) => {
        tab.addEventListener("click", () => {
          this.activePickSlot = tab.getAttribute("data-lo-slot") || "p1";
          this._refreshLoadoutUi();
        });
      });

      this.dom.btnLoBack.addEventListener("click", () => {
        this.openCharSelect(this.pendingMode);
      });

      this.dom.btnLoRandom.addEventListener("click", () => {
        const scList = NinjaGame.SCROLL_LIST;
        const smPool = NinjaGame.SUMMON_LIST.map((s) => s.id);
        for (let i = smPool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [smPool[i], smPool[j]] = [smPool[j], smPool[i]];
        }
        const randSc = scList[Math.floor(Math.random() * scList.length)].id;
        const randSm3 = smPool.slice(0, 3);
        if (this.pendingMode === "online" || this.activePickSlot === "p1") {
          this.selectedP1Scroll = randSc;
          this.selectedP1Summons = randSm3;
        } else {
          this.selectedP2Scroll = randSc;
          this.selectedP2Summons = randSm3;
        }
        this._refreshLoadoutUi();
      });

      this.dom.btnLoConfirm.addEventListener("click", () => {
        this.confirmLoadoutAndStart();
      });

      const getMyLoadout = () => ({
        charId: this.selectedP1Char,
        scrollId: this.selectedP1Scroll,
        summonIds: this._ensureThreeSummons(this.selectedP1Summons),
      });

      this.dom.btnQuickMatch.addEventListener("click", () => {
        this.net.quickMatch(this.dom.serverUrlInput.value.trim(), getMyLoadout());
      });

      this.dom.btnCreateRoom.addEventListener("click", () => {
        this.net.createRoom(this.dom.serverUrlInput.value.trim(), getMyLoadout());
      });

      this.dom.btnJoinRoom.addEventListener("click", () => {
        this.net.joinRoom(
          this.dom.serverUrlInput.value.trim(),
          this.dom.roomCodeInput.value.trim(),
          getMyLoadout()
        );
      });

      this.dom.btnCancelRoom.addEventListener("click", () => {
        this.net.leaveRoom();
        this.dom.onlineWaitingBox.classList.add("hidden");
        this.dom.onlineLobbyActions.classList.remove("hidden");
        this._setOnlineStatus("已取消等待", false);
      });

      this.dom.btnCloseOnline.addEventListener("click", () => {
        if (!this.net.inMatch) {
          this.net.leaveRoom();
        }
        this.closeOnlineModal();
      });

      this.dom.btnToggleTouch.addEventListener("click", () => {
        this.touch.setEnabled(!this.touch.enabled);
        this._syncTouchButtonState();
        this.dom.btnToggleTouch.blur();
      });

      this.dom.btnBackToCover.addEventListener("click", () => {
        this.showCover();
        this.dom.btnBackToCover.blur();
      });

      this.dom.coverStartBtns.forEach((btn) => {
        btn.addEventListener("click", () => {
          const selectedMode = btn.getAttribute("data-start-mode") || "ai";
          this.openCharSelect(selectedMode);
          btn.blur();
        });
      });

      this.dom.btnToggleHitbox.addEventListener("click", () => {
        this.toggleHitboxes();
        this.dom.btnToggleHitbox.blur();
      });

      this.dom.btnPause.addEventListener("click", () => {
        this.togglePause();
        this.dom.btnPause.blur();
      });

      this.dom.btnRestart.addEventListener("click", () => {
        this._handleRestartClick();
        this.dom.btnRestart.blur();
      });

      this.dom.btnOverlayResume.addEventListener("click", () => {
        this.togglePause(false);
      });

      this.dom.btnOverlayRestart.addEventListener("click", () => {
        this._handleRestartClick();
      });

      this.dom.btnOverlayCharSelect.addEventListener("click", () => {
        this.openCharSelect(this.mode === "online" ? "online" : this.mode);
      });

      this.dom.btnOverlayCover.addEventListener("click", () => {
        this.showCover();
      });

      // 全局功能快捷键（输入房间号时不触发）
      window.addEventListener("keydown", (e) => {
        const activeTag = document.activeElement && document.activeElement.tagName;
        if (activeTag === "INPUT" || activeTag === "TEXTAREA") return;

        const onlineOpen = !this.dom.onlineModal.classList.contains("hidden");
        if (onlineOpen) {
          if (e.code === "Escape") this.closeOnlineModal();
          return;
        }

        if (this.onLoadoutSelect) {
          if (e.code === "Enter" || e.code === "Space") {
            e.preventDefault();
            this.confirmLoadoutAndStart();
          } else if (e.code === "Escape") {
            this.openCharSelect(this.pendingMode);
          }
          return;
        }

        if (this.onCharSelect) {
          if (e.code === "Enter" || e.code === "Space") {
            e.preventDefault();
            this.openLoadoutSelect();
          } else if (e.code === "Escape") {
            this.showCover();
          }
          return;
        }

        if (this.onCover) {
          if (e.code === "Enter" || e.code === "Space") {
            e.preventDefault();
            this.openCharSelect("ai");
          }
          return;
        }
        if (e.code === "KeyH") this.toggleHitboxes();
        if (e.code === "KeyP") this.togglePause();
        if (e.code === "KeyR") this._handleRestartClick();
      });
    }

    _handleRestartClick() {
      if (this.onCover) {
        this.startFromCover(this.mode === "online" ? "ai" : this.mode);
        return;
      }
      if (this.mode === "online") {
        if (this.net.inMatch) {
          this.net.requestRematch();
          this.resetRound();
        } else {
          this.openOnlineModal();
        }
        return;
      }
      this.resetRound();
    }

    _syncTouchButtonState() {
      this.dom.btnToggleTouch.textContent = `触控: ${this.touch.enabled ? "开" : "关"}`;
      this.dom.btnToggleTouch.classList.toggle("active", this.touch.enabled);
      if (this.dom.stageContainer) {
        this.dom.stageContainer.classList.toggle("touch-enabled", this.touch.enabled);
      }
    }

    _initCoverParticles() {
      this.coverParticles = [];
      for (let i = 0; i < 48; i++) {
        this.coverParticles.push(this._createCoverParticle(true));
      }
    }

    _createCoverParticle(randomY) {
      const isLeftWind = Math.random() < 0.5;
      return {
        x: isLeftWind ? Math.random() * 640 : 560 + Math.random() * 640,
        y: randomY ? Math.random() * 620 : 620 + Math.random() * 40,
        vx: (isLeftWind ? 1 : -1) * (18 + Math.random() * 42),
        vy: -(32 + Math.random() * 75),
        size: 1.8 + Math.random() * 3.4,
        alpha: 0.35 + Math.random() * 0.6,
        color: isLeftWind
          ? Math.random() < 0.5
            ? "#7dd3fc"
            : "#38bdf8"
          : Math.random() < 0.5
          ? "#fde047"
          : "#fb923c",
      };
    }

    _updateAndDrawCoverFx(dt) {
      const canvas = this.dom.coverFxCanvas;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      for (let i = 0; i < this.coverParticles.length; i++) {
        const p = this.coverParticles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.y < -20 || p.x < -30 || p.x > canvas.width + 30) {
          this.coverParticles[i] = this._createCoverParticle(false);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    showCover() {
      if (this.mode === "online") {
        this.net.leaveRoom();
        this.effects.onEmit = null;
        this.mode = "ai";
        this.dom.modeSelect.value = "ai";
        this._updateOnlineBadge();
      }
      this.onCover = true;
      this.onCharSelect = false;
      this.onLoadoutSelect = false;
      this.paused = false;
      this.touch.resetState();
      this._hideOverlay();
      this.closeOnlineModal();
      this.dom.charSelectScreen.classList.add("hidden");
      this.dom.loadoutScreen.classList.add("hidden");
      this.dom.coverScreen.classList.remove("hidden");
    }

    _buildLoadoutOptions() {
      const renderGroup = (container, list, kind) => {
        if (!container) return;
        container.innerHTML = "";
        for (const item of list) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "lo-option-card";
          btn.setAttribute("data-id", item.id);
          btn.innerHTML = `
            <div class="lo-card-icon" style="background: linear-gradient(135deg, ${item.color}, ${item.secondary});">${item.badge}</div>
            <div class="lo-card-body">
              <div class="lo-card-name">${item.name}</div>
              <div class="lo-card-tag">${item.tag} · CD ${item.cooldown}s</div>
              <div class="lo-card-desc">${item.desc}</div>
            </div>
            <div class="cs-pick-tags"></div>
          `;
          btn.addEventListener("click", () => {
            const isP1 = this.pendingMode === "online" || this.activePickSlot === "p1";
            if (kind === "scroll") {
              if (isP1) this.selectedP1Scroll = item.id;
              else this.selectedP2Scroll = item.id;
            } else {
              const queue = isP1 ? this.selectedP1Summons : this.selectedP2Summons;
              const existingIdx = queue.indexOf(item.id);
              if (existingIdx >= 0) {
                // 点击已选通灵则移出队列，方便重新排 1→2→3 顺序
                queue.splice(existingIdx, 1);
              } else if (queue.length < 3) {
                queue.push(item.id);
              } else {
                // 满 3 只时点击第 4 只则替换第 3 号位
                queue[2] = item.id;
              }
            }
            this._refreshLoadoutUi();
          });
          container.appendChild(btn);
        }
      };
      renderGroup(this.dom.scrollOptionGrid, NinjaGame.SCROLL_LIST, "scroll");
      renderGroup(this.dom.summonOptionGrid, NinjaGame.SUMMON_LIST, "summon");
    }

    openLoadoutSelect() {
      this.onCover = false;
      this.onCharSelect = false;
      this.onLoadoutSelect = true;
      this.activePickSlot = "p1";
      this.dom.coverScreen.classList.add("hidden");
      this.dom.charSelectScreen.classList.add("hidden");
      this.dom.loadoutScreen.classList.remove("hidden");
      this._refreshLoadoutUi();
    }

    _refreshLoadoutUi() {
      const isOnline = this.pendingMode === "online";
      this.dom.loModePill.textContent = isOnline
        ? "第 2 步 · 配置你的联机密卷与通灵"
        : "第 2 步 · 密卷与通灵配置";
      this.dom.loSlotTabs.classList.toggle("hidden", isOnline);
      this.dom.btnLoConfirm.textContent = isOnline
        ? "选好了 · 进入联机大厅"
        : "确认出战 · 3秒开打";

      this.dom.loTabBtns.forEach((tab) => {
        tab.classList.toggle("active", tab.getAttribute("data-lo-slot") === this.activePickSlot);
      });

      this.dom.loSummaryP1.classList.toggle("editing", isOnline || this.activePickSlot === "p1");
      this.dom.loSummaryP2.classList.toggle("editing", !isOnline && this.activePickSlot === "p2");
      this.dom.loSummaryP2.classList.toggle("dimmed", isOnline);

      const c1 = NinjaGame.CHARACTERS[this.selectedP1Char];
      const c2 = NinjaGame.CHARACTERS[this.selectedP2Char];
      const sc1 = NinjaGame.CONFIG.scrolls[this.selectedP1Scroll];
      const sc2 = NinjaGame.CONFIG.scrolls[this.selectedP2Scroll];
      const smText1 = this.selectedP1Summons
        .map((id) => NinjaGame.CONFIG.summons[id].shortName)
        .join("→") || "待选";
      const smText2 = this.selectedP2Summons
        .map((id) => NinjaGame.CONFIG.summons[id].shortName)
        .join("→") || "待选";

      this.dom.loSummaryP1.innerHTML = `
        <strong>${isOnline ? "我方" : "1P"} · ${c1.name}</strong>
        <div class="lo-chip-tags">
          <span class="lo-mini-tag sc">${sc1.shortName}</span>
          <span class="lo-mini-tag sm">${smText1}</span>
        </div>
      `;
      this.dom.loSummaryP2.innerHTML = isOnline
        ? `<strong>2P · 联机对手各自配置</strong>`
        : `
          <strong>2P · ${c2.name}</strong>
          <div class="lo-chip-tags">
            <span class="lo-mini-tag sc">${sc2.shortName}</span>
            <span class="lo-mini-tag sm">${smText2}</span>
          </div>
        `;

      // 更新 1→2→3 顺序槽显示（点击槽位可移除对应通灵重新排序）
      const activeQueue =
        isOnline || this.activePickSlot === "p1"
          ? this.selectedP1Summons
          : this.selectedP2Summons;
      if (this.dom.summonOrderSlots) {
        this.dom.summonOrderSlots.innerHTML = "";
        for (let idx = 0; idx < 3; idx++) {
          const smId = activeQueue[idx];
          const smSpec = smId ? NinjaGame.CONFIG.summons[smId] : null;
          const slotBtn = document.createElement("button");
          slotBtn.type = "button";
          slotBtn.className = `lo-order-slot${smSpec ? "" : " empty"}`;
          slotBtn.innerHTML = `<span class="slot-num">${idx + 1}</span><span>${smSpec ? smSpec.shortName : "空位"}</span>`;
          slotBtn.addEventListener("click", () => {
            if (idx < activeQueue.length) {
              activeQueue.splice(idx, 1);
              this._refreshLoadoutUi();
            }
          });
          this.dom.summonOrderSlots.appendChild(slotBtn);
          if (idx < 2) {
            const arrow = document.createElement("span");
            arrow.className = "lo-order-arrow";
            arrow.textContent = "→";
            this.dom.summonOrderSlots.appendChild(arrow);
          }
        }
      }

      // 密卷卡片高亮
      this.dom.scrollOptionGrid.querySelectorAll(".lo-option-card").forEach((el) => {
        const id = el.getAttribute("data-id");
        const isP1 = id === this.selectedP1Scroll;
        const isP2 = !isOnline && id === this.selectedP2Scroll;
        el.classList.toggle("selected-both", isP1 && isP2);
        el.classList.toggle("selected-p1", isP1 && !isP2);
        el.classList.toggle("selected-p2", isP2 && !isP1);
        const tagsBox = el.querySelector(".cs-pick-tags");
        let html = "";
        if (isP1) html += `<span class="cs-pick-tag p1">${isOnline ? "我方" : "1P"}</span>`;
        if (isP2) html += `<span class="cs-pick-tag p2">2P</span>`;
        tagsBox.innerHTML = html;
      });

      // 通灵卡片高亮（显示当前配置方的 1号/2号/3号 顺序角标）
      this.dom.summonOptionGrid.querySelectorAll(".lo-option-card").forEach((el) => {
        const id = el.getAttribute("data-id");
        const activeOrd = activeQueue.indexOf(id);
        const inP1 = this.selectedP1Summons.includes(id);
        const inP2 = !isOnline && this.selectedP2Summons.includes(id);
        el.classList.toggle("selected-both", inP1 && inP2);
        el.classList.toggle("selected-p1", inP1 && !inP2);
        el.classList.toggle("selected-p2", inP2 && !inP1);
        const tagsBox = el.querySelector(".cs-pick-tags");
        let html = "";
        if (activeOrd >= 0) {
          html += `<span class="cs-pick-tag ord">${activeOrd + 1}号</span>`;
        } else if (!isOnline) {
          if (inP1 && this.activePickSlot !== "p1") html += `<span class="cs-pick-tag p1">1P</span>`;
          if (inP2 && this.activePickSlot !== "p2") html += `<span class="cs-pick-tag p2">2P</span>`;
        }
        tagsBox.innerHTML = html;
      });
    }

    _ensureThreeSummons(queue) {
      const result = (queue || []).filter((id) => !!NinjaGame.CONFIG.summons[id]).slice(0, 3);
      for (const sm of NinjaGame.SUMMON_LIST) {
        if (result.length >= 3) break;
        if (!result.includes(sm.id)) result.push(sm.id);
      }
      return result;
    }

    _buildCharSelectRoster() {
      const grid = this.dom.charRosterGrid;
      if (!grid) return;
      grid.innerHTML = "";
      for (const ch of NinjaGame.CHARACTER_LIST) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cs-roster-item";
        btn.setAttribute("data-char-id", ch.id);
        btn.innerHTML = `
          <div class="cs-roster-avatar" style="background: linear-gradient(135deg, ${ch.colors.primary}, ${ch.colors.secondary});">${ch.badge}</div>
          <div class="cs-roster-info">
            <div class="r-name">${ch.name}</div>
            <div class="r-sub">${ch.title || ""}</div>
          </div>
          <div class="cs-pick-tags"></div>
        `;
        btn.addEventListener("click", () => {
          if (this.pendingMode === "online" || this.activePickSlot === "p1") {
            this.selectedP1Char = ch.id;
          } else {
            this.selectedP2Char = ch.id;
          }
          this._refreshCharSelectUi();
        });
        grid.appendChild(btn);
      }
    }

    openCharSelect(targetMode) {
      if (this.mode === "online") {
        this.net.leaveRoom();
        this.effects.onEmit = null;
        this._updateOnlineBadge();
      }
      this.pendingMode = targetMode || "ai";
      this.activePickSlot = "p1";
      this.onCover = false;
      this.onCharSelect = true;
      this.onLoadoutSelect = false;
      this.paused = false;
      this.touch.resetState();
      this._hideOverlay();
      this.closeOnlineModal();
      this.dom.coverScreen.classList.add("hidden");
      this.dom.loadoutScreen.classList.add("hidden");
      this.dom.charSelectScreen.classList.remove("hidden");
      this._refreshCharSelectUi();
    }

    _refreshCharSelectUi() {
      const isOnline = this.pendingMode === "online";
      const modeNames = {
        ai: "1P VS AI · 选角",
        pvp: "双人同屏 · 选角",
        training: "训练场 · 选角",
        online: "联机对战 · 选择你的出战忍者",
      };
      this.dom.csModePill.textContent = modeNames[this.pendingMode] || "选角";
      this.dom.csSlotTabs.classList.toggle("hidden", isOnline);
      this.dom.btnCsRandom.classList.toggle("hidden", isOnline);
      this.dom.btnCsConfirm.textContent = "下一步 · 选密卷通灵";

      this.dom.csTabBtns.forEach((tab) => {
        tab.classList.toggle("active", tab.getAttribute("data-cs-slot") === this.activePickSlot);
      });

      this.dom.csPreviewP1.classList.toggle("editing", isOnline || this.activePickSlot === "p1");
      this.dom.csPreviewP2.classList.toggle("editing", !isOnline && this.activePickSlot === "p2");
      this.dom.csPreviewP2.classList.toggle("dimmed", isOnline);
      this.dom.csP2SlotLabel.textContent = isOnline
        ? "联机对手将各自选择忍者"
        : this.pendingMode === "pvp"
        ? "2P 玩家忍者"
        : "2P 对手忍者";

      this._renderCharPreviewCard(
        NinjaGame.CHARACTERS[this.selectedP1Char],
        this.dom.csP1Badge,
        this.dom.csP1Name,
        this.dom.csP1Tag,
        this.dom.csP1Stats,
        this.dom.csP1Skills
      );
      this._renderCharPreviewCard(
        NinjaGame.CHARACTERS[this.selectedP2Char],
        this.dom.csP2Badge,
        this.dom.csP2Name,
        this.dom.csP2Tag,
        this.dom.csP2Stats,
        this.dom.csP2Skills
      );

      // 更新底部 4 人列表的高亮角标
      const items = this.dom.charRosterGrid.querySelectorAll(".cs-roster-item");
      items.forEach((el) => {
        const id = el.getAttribute("data-char-id");
        const isP1 = id === this.selectedP1Char;
        const isP2 = !isOnline && id === this.selectedP2Char;
        el.classList.toggle("selected-both", isP1 && isP2);
        el.classList.toggle("selected-p1", isP1 && !isP2);
        el.classList.toggle("selected-p2", isP2 && !isP1);

        const tagsBox = el.querySelector(".cs-pick-tags");
        let html = "";
        if (isP1) html += `<span class="cs-pick-tag p1">${isOnline ? "我方" : "1P"}</span>`;
        if (isP2) html += `<span class="cs-pick-tag p2">2P</span>`;
        tagsBox.innerHTML = html;
      });
    }

    _renderCharPreviewCard(ch, badgeEl, nameEl, tagEl, statsEl, skillsEl) {
      if (!ch) return;
      badgeEl.textContent = ch.badge;
      badgeEl.style.background = `linear-gradient(135deg, ${ch.colors.primary}, ${ch.colors.secondary})`;
      nameEl.textContent = ch.name;
      tagEl.textContent = ch.title || "";
      statsEl.innerHTML = `
        <span class="cs-stat-pill">血量 ${ch.maxHp}</span>
        <span class="cs-stat-pill">移速 ${ch.speedX}</span>
      `;
      skillsEl.innerHTML = `
        <div class="cs-skill-chip"><span class="sk-type">一技能</span><span class="sk-name">${ch.skill1.shortName}</span></div>
        <div class="cs-skill-chip"><span class="sk-type">二技能</span><span class="sk-name">${ch.skill2.shortName}</span></div>
        <div class="cs-skill-chip ult-chip"><span class="sk-type">奥义大招</span><span class="sk-name">${ch.ultimate.shortName}</span></div>
      `;
    }

    applyCharacters(
      p1CharId,
      p2CharId,
      p1ScrollId = this.selectedP1Scroll,
      p2ScrollId = this.selectedP2Scroll,
      p1SummonIds = this.selectedP1Summons,
      p2SummonIds = this.selectedP2Summons
    ) {
      const c1 = NinjaGame.CHARACTERS[p1CharId] || NinjaGame.CHARACTERS.wind_blade;
      const c2 = NinjaGame.CHARACTERS[p2CharId] || NinjaGame.CHARACTERS.flame_thunder;
      const arena = NinjaGame.CONFIG.arena;
      const centerX = (arena.xMin + arena.xMax) * 0.5;
      const midY = (arena.yMin + arena.yMax) * 0.5;
      const spawnOffset = arena.spawnOffsetX || 185;

      this.p1 = new NinjaGame.Fighter("p1", c1, centerX - spawnOffset, midY, 1, p1ScrollId, p1SummonIds);
      this.p2 = new NinjaGame.Fighter("p2", c2, centerX + spawnOffset, midY, -1, p2ScrollId, p2SummonIds);
      this.fighters = [this.p1, this.p2];
    }

    confirmLoadoutAndStart() {
      this.selectedP1Summons = this._ensureThreeSummons(this.selectedP1Summons);
      this.selectedP2Summons = this._ensureThreeSummons(this.selectedP2Summons);
      if (this.pendingMode === "online") {
        this.openOnlineModal();
        const myChar = NinjaGame.CHARACTERS[this.selectedP1Char];
        const mySc = NinjaGame.CONFIG.scrolls[this.selectedP1Scroll];
        const smSeq = this.selectedP1Summons
          .map((id) => NinjaGame.CONFIG.summons[id].shortName)
          .join("→");
        this._setOnlineStatus(
          `出战配置：${myChar.name} + ${mySc.shortName} + 通灵(${smSeq})。请建房、加房或快速匹配！`,
          false
        );
        return;
      }
      this.applyCharacters(
        this.selectedP1Char,
        this.selectedP2Char,
        this.selectedP1Scroll,
        this.selectedP2Scroll,
        this.selectedP1Summons,
        this.selectedP2Summons
      );
      this.startFromCover(this.pendingMode);
    }

    startFromCover(mode) {
      this.net.leaveRoom();
      this.effects.onEmit = null;
      this.mode = mode;
      this.dom.modeSelect.value = mode;
      this.onCover = false;
      this.onCharSelect = false;
      this.onLoadoutSelect = false;
      this.dom.coverScreen.classList.add("hidden");
      this.dom.charSelectScreen.classList.add("hidden");
      this.dom.loadoutScreen.classList.add("hidden");
      this._updateOnlineBadge();
      this.resetRound();
    }

    toggleHitboxes() {
      this.showHitboxes = !this.showHitboxes;
      this.dom.btnToggleHitbox.textContent = `判定框: ${this.showHitboxes ? "开" : "关"}`;
      this.dom.btnToggleHitbox.classList.toggle("active", this.showHitboxes);
    }

    togglePause(forceState) {
      if (this.roundOver || this.mode === "online") return;
      this.paused = typeof forceState === "boolean" ? forceState : !this.paused;
      this.dom.btnPause.textContent = this.paused ? "继续" : "暂停";
      if (this.paused) {
        this._showOverlay("PAUSED", "战斗暂停", "按 P 键或点击按钮继续决斗", true);
      } else {
        this._hideOverlay();
      }
    }

    resetRound() {
      this.p1.reset();
      this.p2.reset();
      this.ai.reset();
      this.effects.clear();
      this.touch.resetState();
      this.projectiles = [];
      this.hitstopTimer = 0;
      this.cutInFreezeTimer = 0;
      this.roundOver = false;
      this.roundResult = null;
      this.paused = false;
      this.syncBroadcastTimer = 0;
      this.timeLeft = NinjaGame.CONFIG.combat.roundDuration;
      this.countdownTimer = 3.0; // 每局开战前 3 秒倒计时（3 -> 2 -> 1 -> FIGHT!）
      this.fightBannerTimer = 0;
      this.net.resetMatchCounters();

      if (this.mode === "training") {
        this.p1.chakra = NinjaGame.CONFIG.combat.maxChakra;
      }

      const modeLabels = {
        ai: "1P VS AI",
        pvp: "1P VS 2P",
        training: "TRAINING",
        online: this.net.role === "p2" ? "ONLINE 2P" : "ONLINE 1P",
      };
      this.dom.modeLabel.textContent = modeLabels[this.mode] || "DUEL";
      this.dom.btnPause.textContent = "暂停";
      this._hideOverlay();
      this._updateCamera(0, true);
      this._syncStaticHud();
      this._updateHud();
    }

    /**
     * 更新摄影机：让操控角色保持在镜头中心，并严格限制在地图边界内不露黑边
     */
    _updateCamera(dt, instant = false) {
      const cfg = NinjaGame.CONFIG;
      const arena = cfg.arena;
      const camCfg = cfg.camera;
      const zoom = camCfg.zoom;
      const viewW = this.canvas.width / zoom;
      const viewH = this.canvas.height / zoom;
      const maxCamX = Math.max(0, arena.worldWidth - viewW);
      const maxCamY = Math.max(0, arena.worldHeight - viewH);

      // 决定镜头追踪目标：单人/训练/联机锁定自己角色居中；同屏双人追踪中点避免副玩家出画
      let focusX;
      let focusY;
      let focusZ;
      if (this.mode === "pvp") {
        focusX = (this.p1.x + this.p2.x) * 0.5;
        focusY = (this.p1.y + this.p2.y) * 0.5;
        focusZ = Math.max(this.p1.z, this.p2.z);
      } else {
        const focusFighter =
          this.mode === "online" && this.net && this.net.role === "p2"
            ? this.p2
            : this.p1;
        focusX = focusFighter.x;
        focusY = focusFighter.y;
        focusZ = focusFighter.z;
      }

      const rawTargetX = focusX - viewW * 0.5;
      const rawTargetY =
        focusY - focusZ * camCfg.airFollowRatio - camCfg.verticalBias - viewH * 0.5;

      const targetX = Math.max(0, Math.min(maxCamX, rawTargetX));
      const targetY = Math.max(0, Math.min(maxCamY, rawTargetY));

      this.camera.zoom = zoom;
      if (instant || dt <= 0) {
        this.camera.x = targetX;
        this.camera.y = targetY;
      } else {
        const lerp = 1 - Math.exp(-camCfg.smoothSpeed * dt);
        this.camera.x += (targetX - this.camera.x) * lerp;
        this.camera.y += (targetY - this.camera.y) * lerp;
      }

      // 最终二次钳制，绝对杜绝黑边
      this.camera.x = Math.max(0, Math.min(maxCamX, this.camera.x));
      this.camera.y = Math.max(0, Math.min(maxCamY, this.camera.y));
    }

    _syncStaticHud() {
      const bindInfo = (fighter, d) => {
        const selfMark =
          this.mode === "online" && this.net.role === fighter.slot ? " (你)" : "";
        d.name.textContent = `${fighter.config.name}${selfMark}`;
        d.portrait.textContent = fighter.config.badge;
        d.portrait.style.background = `linear-gradient(135deg, ${fighter.config.colors.primary}, ${fighter.config.colors.secondary})`;
        d.skill1Name.textContent = fighter.config.skill1.shortName;
        d.skill2Name.textContent = fighter.config.skill2.shortName;
        d.ultName.textContent = fighter.config.ultimate.shortName;
        if (d.scrollName && fighter.scrollSpec) d.scrollName.textContent = fighter.scrollSpec.shortName;
        if (d.summonName && fighter.summonSpec) d.summonName.textContent = fighter.summonSpec.shortName;
      };
      bindInfo(this.p1, this.dom.p1);
      bindInfo(this.p2, this.dom.p2);
    }

    triggerUltimateCutIn(fighter, ultSpec) {
      this.cutInFreezeTimer = ultSpec.cutInDuration;
      this.effects.triggerCutIn(fighter, ultSpec.cutInText, ultSpec.color, ultSpec.cutInDuration);
    }

    checkMeleeHit(attacker, defender, hitbox, hitInfo) {
      if (attacker.currentHitTargets.has(defender)) return false;
      if (!boxesIntersect25D(hitbox, defender.getHurtbox())) return false;

      const landed = defender.receiveHit(attacker, hitInfo, this);
      if (landed) {
        attacker.currentHitTargets.add(defender);
        attacker.registerComboHit();
        if (hitInfo.chakraGain > 0) {
          attacker.gainChakra(hitInfo.chakraGain);
        }
        this.hitstopTimer = Math.max(this.hitstopTimer, hitInfo.hitstop || 0);
        this.effects.addShake(hitInfo.shake || 4, 0.14);
      }
      return landed;
    }

    _loop(timestamp) {
      if (!this.lastTimestamp) this.lastTimestamp = timestamp;
      const elapsed = Math.min(0.05, (timestamp - this.lastTimestamp) / 1000);
      this.lastTimestamp = timestamp;

      if (this.onCover) {
        this._updateAndDrawCoverFx(elapsed);
      } else if (!this.onCharSelect && !this.onLoadoutSelect && !this.paused) {
        this.accumulator += elapsed;
        while (this.accumulator >= this.fixedDt) {
          this._step(this.fixedDt, timestamp);
          this.accumulator -= this.fixedDt;
        }
      }

      this.renderer.render(this);
      this._updateHud();
      requestAnimationFrame(this._loop);
    }

    _step(dt, timestamp) {
      this.input.update(dt);
      this.touch.update(dt);

      // 联机客机(2P)：上报本地操控（支持手机触控 + WASD + 方向键），画面状态由房主快照驱动
      if (this.mode === "online" && this.net.role === "p2") {
        if (!this.roundOver && this.countdownTimer <= 0 && this.net.inMatch) {
          const guestCmd = mergeCommands(
            this.input.getPlayerCommands(NinjaGame.CONFIG.keys.p1),
            this.input.getPlayerCommands(NinjaGame.CONFIG.keys.p2),
            this.touch.getCommands()
          );
          this.net.pushGuestCommands(guestCmd, timestamp || performance.now());
        }
        this.p1.animTime += dt;
        this.p2.animTime += dt;
        this.effects.update(dt);
        this._updateCamera(dt);
        this.input.endFrame();
        this.touch.endFrame();
        return;
      }

      if (this.mode === "online" && this.net.role === "p1") {
        this.net.updateRemoteBuffers(dt);
      }

      // 开局 3 秒倒计时期间：锁定角色操控与 60 秒战时，仅播放待机呼吸与镜头就位
      if (this.countdownTimer > 0) {
        this.countdownTimer = Math.max(0, this.countdownTimer - dt);
        if (this.countdownTimer <= 0) {
          this.fightBannerTimer = 0.7;
          this.effects.addShake(5, 0.14);
        }
        this.p1.animTime += dt;
        this.p2.animTime += dt;
        this.effects.update(dt);
        this._updateCamera(dt);
        this._maybeBroadcastSnapshot(dt);
        this.input.endFrame();
        this.touch.endFrame();
        return;
      }

      if (this.fightBannerTimer > 0) {
        this.fightBannerTimer = Math.max(0, this.fightBannerTimer - dt);
      }

      // 奥义特写期间定格场景，仅更新特效计时
      if (this.cutInFreezeTimer > 0) {
        this.cutInFreezeTimer = Math.max(0, this.cutInFreezeTimer - dt);
        this.effects.update(dt);
        this._maybeBroadcastSnapshot(dt);
        this.input.endFrame();
        this.touch.endFrame();
        return;
      }

      // 打击顿帧（Hitstop）
      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
        this.effects.update(dt);
        this._maybeBroadcastSnapshot(dt);
        this.input.endFrame();
        this.touch.endFrame();
        return;
      }

      // 回合倒计时（训练场不消耗时间）
      if (!this.roundOver && this.mode !== "training") {
        this.timeLeft = Math.max(0, this.timeLeft - dt);
        if (this.timeLeft <= 0) {
          this._finishByTimeout();
        }
      }

      const emptyCmd = {
        moveX: 0,
        moveY: 0,
        attack: false,
        skill1: false,
        skill2: false,
        ultimate: false,
        sub: false,
        scroll: false,
        summon: false,
        consume: () => {},
      };

      const cmd1 = this.roundOver
        ? emptyCmd
        : mergeCommands(
            this.input.getPlayerCommands(NinjaGame.CONFIG.keys.p1),
            this.touch.getCommands()
          );

      let cmd2 = emptyCmd;
      if (!this.roundOver) {
        if (this.mode === "online" && this.net.role === "p1") {
          cmd2 = this.net.getRemoteGuestCommands();
        } else if (this.mode === "pvp") {
          cmd2 = this.input.getPlayerCommands(NinjaGame.CONFIG.keys.p2);
        } else {
          cmd2 = this.ai.getCommands(dt, this.p2, this.p1, this);
        }
      }

      this.p1.update(dt, cmd1, this.p2, this);
      this.p2.update(dt, cmd2, this.p1, this);

      // 训练场自动恢复木桩血量
      if (this.mode === "training" && this.p2.state === "idle" && this.p2.hp < this.p2.maxHp) {
        this.p2.hp = Math.min(this.p2.maxHp, this.p2.hp + 280 * dt);
      }

      // 飞行道具更新与命中检测
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const proj = this.projectiles[i];
        proj.update(dt, this.effects);
        if (!proj.alive) {
          this.projectiles.splice(i, 1);
          continue;
        }

        const target = proj.owner === this.p1 ? this.p2 : this.p1;
        if (!proj.hitTargets.has(target) && boxesIntersect25D(proj.getHitbox(), target.getHurtbox())) {
          const landed = target.receiveHit(
            proj.owner,
            {
              damage: proj.spec.damage,
              hitstun: proj.spec.hitstun,
              knockbackX: proj.spec.knockbackX,
              launchZ: proj.spec.launchZ,
              hitstop: proj.spec.hitstop,
              shake: proj.spec.shake,
              sweepGround: proj.spec.sweepGround,
              sparkColor: proj.spec.accentColor,
            },
            this
          );

          if (landed) {
            proj.hitTargets.add(target);
            proj.owner.registerComboHit();
            if (proj.chakraGainOnHit > 0) {
              proj.owner.gainChakra(proj.chakraGainOnHit);
            }
            this.hitstopTimer = Math.max(this.hitstopTimer, proj.spec.hitstop || 0.05);
            this.effects.addShake(proj.spec.shake || 7, 0.16);
            if (!proj.spec.pierce) {
              proj.explode(this.effects);
              this.projectiles.splice(i, 1);
            }
          }
        }
      }

      this.effects.update(dt);
      this._updateCamera(dt);

      // 胜负检测（训练场不结束）
      if (!this.roundOver && this.mode !== "training") {
        if (this.p1.hp <= 0 || this.p2.hp <= 0) {
          this.roundOver = true;
          let desc = "平局！双方同时倒下";
          if (this.p1.hp > 0 && this.p2.hp <= 0) {
            desc = `${this.p1.config.name} (1P) 获得决斗胜利！`;
          } else if (this.p2.hp > 0 && this.p1.hp <= 0) {
            desc = `${this.p2.config.name} (2P) 获得决斗胜利！`;
          }
          this.roundResult = { subtitle: "DUEL FINISH", title: "K.O.", desc };
          setTimeout(() => {
            if (this.roundOver && this.roundResult) {
              this._showOverlay(
                this.roundResult.subtitle,
                this.roundResult.title,
                this.roundResult.desc,
                false
              );
            }
          }, 650);
        }
      }

      this._maybeBroadcastSnapshot(dt);
      this.input.endFrame();
      this.touch.endFrame();
    }

    _maybeBroadcastSnapshot(dt) {
      if (this.mode !== "online" || this.net.role !== "p1" || !this.net.inMatch) return;
      this.syncBroadcastTimer += dt;
      if (this.syncBroadcastTimer < 1 / 30) return;
      this.syncBroadcastTimer = 0;

      const snapshot = {
        t: Math.round(this.timeLeft * 10) / 10,
        cd: Math.round(this.countdownTimer * 100) / 100,
        fb: Math.round(this.fightBannerTimer * 100) / 100,
        ro: this.roundOver ? 1 : 0,
        res: this.roundResult,
        p1: this.p1.toNetState(),
        p2: this.p2.toNetState(),
        pr: this.projectiles.map((p) => ({
          x: Math.round(p.x),
          y: Math.round(p.y),
          z: Math.round(p.z),
          f: p.facing,
          age: Math.round(p.age * 100) / 100,
          st: p.spec.style,
          c: p.spec.color,
          ac: p.spec.accentColor,
          w: p.spec.width,
          dy: p.spec.depthY,
          z1: p.spec.minZ,
          z2: p.spec.maxZ,
        })),
      };
      this.net.sendStateSync(snapshot);
    }

    _applyOnlineSnapshot(s) {
      if (!s) return;
      this.timeLeft = s.t;
      this.countdownTimer = s.cd || 0;
      this.fightBannerTimer = s.fb || 0;
      this.p1.applyNetState(s.p1);
      this.p2.applyNetState(s.p2);

      // 同步飞行道具渲染实体
      this.projectiles = (s.pr || []).map((item) => ({
        x: item.x,
        y: item.y,
        z: item.z,
        facing: item.f,
        age: item.age,
        spec: {
          style: item.st,
          color: item.c,
          accentColor: item.ac,
          width: item.w,
          depthY: item.dy,
          minZ: item.z1,
          maxZ: item.z2,
        },
        getHitbox() {
          return {
            x1: this.x - this.spec.width * 0.5,
            x2: this.x + this.spec.width * 0.5,
            y: this.y,
            depthY: this.spec.depthY,
            minZ: this.z + this.spec.minZ,
            maxZ: this.z + this.spec.maxZ,
          };
        },
      }));

      if (s.ro && !this.roundOver) {
        this.roundOver = true;
        this.roundResult = s.res;
        if (s.res) {
          setTimeout(() => {
            if (this.roundOver && this.roundResult) {
              this._showOverlay(
                this.roundResult.subtitle,
                this.roundResult.title,
                this.roundResult.desc,
                false
              );
            }
          }, 500);
        }
      } else if (!s.ro && this.roundOver) {
        this.roundOver = false;
        this.roundResult = null;
        this._hideOverlay();
      }
    }

    _finishByTimeout() {
      this.roundOver = true;
      let desc = "平局！双方血量一致";
      if (this.p1.hp > this.p2.hp) {
        desc = `时间到！${this.p1.config.name} (1P) 血量领先获胜`;
      } else if (this.p2.hp > this.p1.hp) {
        desc = `时间到！${this.p2.config.name} (2P) 血量领先获胜`;
      }
      this.roundResult = { subtitle: "TIME UP", title: "时间结束", desc };
      this._showOverlay("TIME UP", "时间结束", desc, false);
    }

    _showOverlay(subtitle, title, desc, showResume) {
      this.dom.overlaySubtitle.textContent = subtitle;
      this.dom.overlayTitle.textContent = title;
      this.dom.overlayDesc.textContent = desc;
      this.dom.btnOverlayResume.classList.toggle("hidden", !showResume);
      this.dom.overlay.classList.remove("hidden");
    }

    _hideOverlay() {
      this.dom.overlay.classList.add("hidden");
    }

    _updateHud() {
      this.dom.timerValue.textContent =
        this.mode === "training" ? "∞" : Math.ceil(this.timeLeft).toString();

      this._updatePlayerHud(this.p1, this.dom.p1);
      this._updatePlayerHud(this.p2, this.dom.p2);
      this._updateOnlineBadge();

      // 移动端触控按键自动绑定到当前玩家操控的角色（联机 2P 自动显示赤焰技能！）
      const controlledFighter =
        this.mode === "online" && this.net.role === "p2" ? this.p2 : this.p1;
      this.touch.syncHud(controlledFighter);
    }

    _updatePlayerHud(fighter, d) {
      const hpPercent = Math.max(0, (fighter.hp / fighter.maxHp) * 100);
      d.hpFill.style.width = `${hpPercent}%`;
      d.hpTrail.style.width = `${hpPercent}%`;
      d.hpText.textContent = `${Math.ceil(fighter.hp)} / ${fighter.maxHp}`;

      d.chakraOrbs.forEach((orb, idx) => {
        orb.classList.toggle("filled", idx < fighter.chakra);
      });

      d.combo.textContent = fighter.comboCount >= 2 ? `${fighter.comboCount} HIT!` : "";

      if (fighter.subCd > 0) {
        d.subBadge.textContent = `替身 ${Math.ceil(fighter.subCd)}s`;
        d.subBadge.classList.add("cooling");
      } else {
        d.subBadge.textContent = "替身 就绪";
        d.subBadge.classList.remove("cooling");
      }

      this._setMask(d.skill1Mask, fighter.skill1Cd);
      this._setMask(d.skill2Mask, fighter.skill2Cd);
      this._setMask(d.subMask, fighter.subCd);
      this._setMask(d.scrollMask, fighter.scrollCd);
      this._setMask(d.summonMask, fighter.summonCd);
      if (d.summonName) {
        const nextSm = fighter.getNextSummonSpec ? fighter.getNextSummonSpec() : fighter.summonSpec;
        d.summonName.textContent = nextSm ? nextSm.shortName : "无";
      }
      if (d.summonCharges) {
        d.summonCharges.textContent = String(fighter.summonCharges);
      }

      const ultReady = fighter.chakra >= fighter.config.ultimate.chakraCost;
      d.ultSlot.classList.toggle("ready", ultReady);
      if (!ultReady) {
        d.ultMask.textContent = `${fighter.chakra}/${fighter.config.ultimate.chakraCost}`;
        d.ultMask.classList.add("visible");
      } else {
        d.ultMask.classList.remove("visible");
      }
    }

    _setMask(el, cd) {
      if (cd > 0.05) {
        el.textContent = Math.ceil(cd).toString();
        el.classList.add("visible");
      } else {
        el.classList.remove("visible");
      }
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    NinjaGame.instance = new Game();
  });
})(window);

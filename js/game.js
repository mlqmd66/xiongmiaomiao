(function (global) {
  const StreetArena = (global.StreetArena = global.StreetArena || {});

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
    let escape = false;
    let item = false;
    let pet = false;

    for (const c of cmds) {
      if (!c) continue;
      if (Math.abs(c.moveX) > Math.abs(moveX)) moveX = c.moveX;
      if (Math.abs(c.moveY) > Math.abs(moveY)) moveY = c.moveY;
      if (c.attack) attack = true;
      if (c.skill1) skill1 = true;
      if (c.skill2) skill2 = true;
      if (c.ultimate) ultimate = true;
      if (c.escape) escape = true;
      if (c.item) item = true;
      if (c.pet) pet = true;
    }

    return {
      moveX,
      moveY,
      attack,
      skill1,
      skill2,
      ultimate,
      escape,
      item,
      pet,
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
      this.renderer = new StreetArena.Renderer(this.canvas);
      this.audio = new StreetArena.AudioEngine();
      this.audio.bindGlobalUiSounds();
      this.input = new StreetArena.InputManager();
      this.touch = new StreetArena.TouchController();
      this.effects = new StreetArena.EffectsManager();
      this.ai = new StreetArena.FighterAI();
      this.demoAi1 = new StreetArena.FighterAI();
      this.coverMenuIndex = 0;
      this.lastCountdownInt = 0;

      this.mode = "ai"; // ai | pvp | training | online
      this.onCover = true;
      this.onCharSelect = false;
      this.activePrepTab = "char"; // char | item | pet
      this.pendingMode = "ai";
      this.selectedP1Char = "wind_blade";
      this.selectedP2Char = "flame_thunder";
      this.selectedP1Item = "emp_tower";
      this.selectedP2Item = "shield_serum";
      this.selectedP1Pets = ["street_frog", "cyber_hounds", "neon_python"];
      this.selectedP2Pets = ["toxic_lizard", "street_frog", "cyber_hounds"];
      this.activePickSlot = "p1";

      this.showHitboxes = false;
      this.paused = false;
      this.pausedBySettings = false;
      this.roundOver = false;
      this.roundResult = null;
      this.timeLeft = StreetArena.CONFIG.combat.roundDuration;
      this.countdownTimer = 0;
      this.fightBannerTimer = 0;

      this.hitstopTimer = 0;
      this.cutInFreezeTimer = 0;
      this.projectiles = [];
      this.syncBroadcastTimer = 0;

      const arena = StreetArena.CONFIG.arena;
      const centerX = (arena.xMin + arena.xMax) * 0.5;
      const midY = (arena.yMin + arena.yMax) * 0.5;
      const spawnOffset = arena.spawnOffsetX || 240;
      this.p1 = new StreetArena.Fighter("p1", StreetArena.CHARACTERS.wind_blade, centerX - spawnOffset, midY, 1);
      this.p2 = new StreetArena.Fighter("p2", StreetArena.CHARACTERS.flame_thunder, centerX + spawnOffset, midY, -1);
      this.fighters = [this.p1, this.p2];

      // 摄影机状态（锁定角色居中 + 严格限制在地图范围内不露黑边）
      this.camera = {
        x: 0,
        y: 0,
        zoom: StreetArena.CONFIG.camera.zoom,
      };
      this.cameraZoomPunch = 0;

      this._cacheHudDom();
      this._buildCharSelectRoster();
      this._buildLoadoutOptions();
      this._initNetwork();
      this._bindUiEvents();
      this._syncTouchButtonState();
      this._syncAudioButtonState();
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
        btnFullscreen: document.getElementById("btnFullscreen"),
        btnSettings: document.getElementById("btnSettings"),
        settingsModal: document.getElementById("settingsModal"),
        btnCloseSettings: document.getElementById("btnCloseSettings"),
        btnOnlineLobby: document.getElementById("btnOnlineLobby"),
        btnCharSelect: document.getElementById("btnCharSelect"),
        btnToggleAudio: document.getElementById("btnToggleAudio"),
        btnToggleTouch: document.getElementById("btnToggleTouch"),
        btnBackToCover: document.getElementById("btnBackToCover"),
        btnToggleHitbox: document.getElementById("btnToggleHitbox"),
        btnPause: document.getElementById("btnPause"),
        btnRestart: document.getElementById("btnRestart"),

        coverScreen: document.getElementById("coverScreen"),
        coverMenuBtns: Array.from(document.querySelectorAll("#coverMenuList .cover-btn")),
        coverStartBtns: Array.from(document.querySelectorAll("[data-start-mode]")),
        btnCoverOnline: document.getElementById("btnCoverOnline"),
        coverAudioTip: document.getElementById("coverAudioTip"),

        charSelectScreen: document.getElementById("charSelectScreen"),
        csHeroPortrait: document.getElementById("csHeroPortrait"),
        csHeroWatermark: document.getElementById("csHeroWatermark"),
        csModePill: document.getElementById("csModePill"),
        csSlotTabs: document.getElementById("csSlotTabs"),
        csTabBtns: Array.from(document.querySelectorAll("[data-cs-slot]")),
        csPrepTabBtns: Array.from(document.querySelectorAll("[data-prep-tab]")),
        csSelfPill: document.getElementById("csSelfPill"),
        csHeroBadge: document.getElementById("csHeroBadge"),
        csHeroName: document.getElementById("csHeroName"),
        csHeroTag: document.getElementById("csHeroTag"),
        csHeroStats: document.getElementById("csHeroStats"),
        csHeroSkills: document.getElementById("csHeroSkills"),
        csLoadoutStrip: document.getElementById("csLoadoutStrip"),
        prepPaneChar: document.getElementById("prepPaneChar"),
        prepPaneItem: document.getElementById("prepPaneItem"),
        prepPanePet: document.getElementById("prepPanePet"),
        charRosterGrid: document.getElementById("charRosterGrid"),
        itemOptionGrid: document.getElementById("itemOptionGrid"),
        petOptionGrid: document.getElementById("petOptionGrid"),
        petOrderSlots: document.getElementById("petOrderSlots"),
        btnCsBack: document.getElementById("btnCsBack"),
        btnCsRandom: document.getElementById("btnCsRandom"),
        btnCsConfirm: document.getElementById("btnCsConfirm"),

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
        energyOrbs: Array.from(document.querySelectorAll(`#${prefix}EnergyOrbs .orb`)),
        combo: document.getElementById(`${prefix}Combo`),
        escapeBadge: document.getElementById(`${prefix}EscapeBadge`),
        attackSlot: document.getElementById(`${prefix}AttackSlot`),
        attackName: document.getElementById(`${prefix}AttackName`),
        skill1Slot: document.getElementById(`${prefix}Skill1Slot`),
        skill1Name: document.getElementById(`${prefix}Skill1Name`),
        skill1Mask: document.getElementById(`${prefix}Skill1Mask`),
        skill2Slot: document.getElementById(`${prefix}Skill2Slot`),
        skill2Name: document.getElementById(`${prefix}Skill2Name`),
        skill2Mask: document.getElementById(`${prefix}Skill2Mask`),
        ultSlot: document.getElementById(`${prefix}UltSlot`),
        ultName: document.getElementById(`${prefix}UltName`),
        ultMask: document.getElementById(`${prefix}UltMask`),
        escapeMask: document.getElementById(`${prefix}EscapeMask`),
        itemName: document.getElementById(`${prefix}ItemName`),
        itemMask: document.getElementById(`${prefix}ItemMask`),
        petName: document.getElementById(`${prefix}PetName`),
        petMask: document.getElementById(`${prefix}PetMask`),
        petCharges: document.getElementById(`${prefix}PetCharges`),
      };
    }

    _initNetwork() {
      this.net = new StreetArena.NetworkManager({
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
          this.dom.coverScreen.classList.add("hidden");
          this.dom.charSelectScreen.classList.add("hidden");
          this._syncMenuModeClass();
          this.mode = "online";
          this.applyCharacters(
            info.p1Char || "wind_blade",
            info.p2Char || "flame_thunder",
            info.p1Item || "emp_tower",
            info.p2Item || "emp_tower",
            info.p1Pets || ["street_frog", "cyber_hounds", "neon_python"],
            info.p2Pets || ["toxic_lizard", "street_frog", "cyber_hounds"]
          );
          this.resetRound();
          this._updateOnlineBadge();

          // 房主将特效事件实时同步给客机
          this.effects.onEmit =
            role === "p1" ? (ev) => this.net.sendFxEvent(ev) : null;

          const arena = StreetArena.CONFIG.arena;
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

    openSettingsModal() {
      if (!this.onCover && !this.onCharSelect && !this.roundOver && this.mode !== "online" && !this.paused) {
        this.paused = true;
        this.pausedBySettings = true;
      }
      this.dom.settingsModal.classList.remove("hidden");
    }

    closeSettingsModal(resumeIfAutoPaused = true) {
      this.dom.settingsModal.classList.add("hidden");
      if (resumeIfAutoPaused && this.pausedBySettings) {
        this.paused = false;
        this.pausedBySettings = false;
      }
    }

    _bindUiEvents() {
      if (this.dom.btnFullscreen) {
        const syncFullscreenUi = () => {
          const isNativeFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
          const isPseudoFs = document.body.classList.contains("pseudo-fullscreen");
          const active = isNativeFs || isPseudoFs;
          this.dom.btnFullscreen.classList.toggle("active", active);
          this.dom.btnFullscreen.textContent = active ? "✕" : "⛶";
          this.dom.btnFullscreen.title = active ? "退出全屏" : "全屏模式";
        };

        this.dom.btnFullscreen.addEventListener("click", async () => {
          const docEl = document.documentElement;
          const isNativeFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
          const isPseudoFs = document.body.classList.contains("pseudo-fullscreen");
          if (isNativeFs) {
            try {
              if (document.exitFullscreen) await document.exitFullscreen();
              else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
            } catch (_) {}
            try {
              if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
            } catch (_) {}
          } else if (isPseudoFs) {
            document.body.classList.remove("pseudo-fullscreen");
          } else {
            let enteredNative = false;
            try {
              if (docEl.requestFullscreen) {
                await docEl.requestFullscreen({ navigationUI: "hide" });
                enteredNative = true;
              } else if (docEl.webkitRequestFullscreen) {
                docEl.webkitRequestFullscreen();
                enteredNative = true;
              }
            } catch (_) {
              enteredNative = false;
            }
            if (enteredNative) {
              try {
                if (screen.orientation && screen.orientation.lock) {
                  await screen.orientation.lock("landscape");
                }
              } catch (_) {}
            } else {
              // iOS Safari 等不支持原生全屏的浏览器：启用满屏沉浸模式并收起地址栏
              document.body.classList.add("pseudo-fullscreen");
              setTimeout(() => window.scrollTo(0, 1), 60);
            }
          }
          syncFullscreenUi();
          this.dom.btnFullscreen.blur();
        });

        document.addEventListener("fullscreenchange", syncFullscreenUi);
        document.addEventListener("webkitfullscreenchange", syncFullscreenUi);
      }

      this.dom.btnSettings.addEventListener("click", () => {
        if (this.dom.settingsModal.classList.contains("hidden")) {
          this.openSettingsModal();
        } else {
          this.closeSettingsModal(true);
        }
        this.dom.btnSettings.blur();
      });

      this.dom.btnCloseSettings.addEventListener("click", () => {
        this.closeSettingsModal(true);
      });

      this.dom.settingsModal.addEventListener("click", (e) => {
        if (e.target === this.dom.settingsModal) {
          this.closeSettingsModal(true);
        }
      });

      this.dom.modeSelect.addEventListener("change", (e) => {
        if (this.mode === "online") {
          this.net.leaveRoom();
          this.effects.onEmit = null;
        }
        this.mode = e.target.value;
        this._updateOnlineBadge();
        this.closeSettingsModal(false);
        if (this.onCover || this.onCharSelect) {
          this.openCharSelect(this.mode);
        } else {
          this.resetRound();
        }
        e.target.blur();
      });

      this.dom.btnOnlineLobby.addEventListener("click", () => {
        this.closeSettingsModal(false);
        this.openCharSelect("online");
        this.dom.btnOnlineLobby.blur();
      });

      this.dom.btnCharSelect.addEventListener("click", () => {
        this.closeSettingsModal(false);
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
          this._refreshPrepScreenUi(true);
        });
      });

      this.dom.csPrepTabBtns.forEach((tab) => {
        tab.addEventListener("click", () => {
          this.activePrepTab = tab.getAttribute("data-prep-tab") || "char";
          this._refreshPrepScreenUi(false);
        });
      });

      this.dom.btnCsBack.addEventListener("click", () => {
        this.showCover();
      });

      this.dom.btnCsRandom.addEventListener("click", () => {
        const viewingP1 = this.pendingMode !== "pvp" || this.activePickSlot === "p1";
        const chars = StreetArena.CHARACTER_LIST;
        const items = StreetArena.ITEM_LIST;
        const petPool = StreetArena.PET_LIST.map((s) => s.id);
        for (let i = petPool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [petPool[i], petPool[j]] = [petPool[j], petPool[i]];
        }
        const randChar = chars[Math.floor(Math.random() * chars.length)].id;
        const randItem = items[Math.floor(Math.random() * items.length)].id;
        const randPets3 = petPool.slice(0, 3);
        if (viewingP1) {
          this.selectedP1Char = randChar;
          this.selectedP1Item = randItem;
          this.selectedP1Pets = randPets3;
        } else {
          this.selectedP2Char = randChar;
          this.selectedP2Item = randItem;
          this.selectedP2Pets = randPets3;
        }
        this._refreshPrepScreenUi(true);
      });

      this.dom.btnCsConfirm.addEventListener("click", () => {
        this.confirmLoadoutAndStart();
      });

      const getMyLoadout = () => ({
        charId: this.selectedP1Char,
        itemId: this.selectedP1Item,
        petIds: this._ensureThreePets(this.selectedP1Pets),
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

      if (this.dom.btnToggleAudio) {
        this.dom.btnToggleAudio.addEventListener("click", () => {
          this.audio.setEnabled(!this.audio.enabled);
          this._syncAudioButtonState();
          if (this.audio.enabled) this.audio.playClick(false);
          this.dom.btnToggleAudio.blur();
        });
      }

      this.dom.btnToggleTouch.addEventListener("click", () => {
        this.touch.setEnabled(!this.touch.enabled);
        this._syncTouchButtonState();
        this.dom.btnToggleTouch.blur();
      });

      this.dom.coverMenuBtns.forEach((btn, idx) => {
        btn.addEventListener("pointerenter", () => {
          this._setCoverFocus(idx, false);
        });
      });

      this.dom.btnBackToCover.addEventListener("click", () => {
        this.closeSettingsModal(false);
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
        this.closeSettingsModal(false);
        this.pausedBySettings = false;
        this.togglePause();
        this.dom.btnPause.blur();
      });

      this.dom.btnRestart.addEventListener("click", () => {
        this.closeSettingsModal(false);
        this.pausedBySettings = false;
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

        const settingsOpen = !this.dom.settingsModal.classList.contains("hidden");
        if (settingsOpen) {
          if (e.code === "Escape") this.closeSettingsModal(true);
          return;
        }

        const onlineOpen = !this.dom.onlineModal.classList.contains("hidden");
        if (onlineOpen) {
          if (e.code === "Escape") this.closeOnlineModal();
          return;
        }

        if (this.onCharSelect) {
          if (e.code === "Enter" || e.code === "Space") {
            e.preventDefault();
            this.audio.playClick(true);
            this.confirmLoadoutAndStart();
          } else if (e.code === "Escape") {
            this.audio.playBack();
            this.showCover();
          }
          return;
        }

        if (this.onCover) {
          if (e.code === "ArrowUp" || e.code === "KeyW") {
            e.preventDefault();
            this._setCoverFocus(this.coverMenuIndex - 1, true);
          } else if (e.code === "ArrowDown" || e.code === "KeyS") {
            e.preventDefault();
            this._setCoverFocus(this.coverMenuIndex + 1, true);
          } else if (e.code === "Enter" || e.code === "Space") {
            e.preventDefault();
            const activeBtn = this.dom.coverMenuBtns[this.coverMenuIndex];
            if (activeBtn) {
              this.audio.playClick(true);
              activeBtn.click();
            } else {
              this.openCharSelect("ai");
            }
          } else if (e.code === "Escape") {
            this.openSettingsModal();
          }
          return;
        }
        if (e.code === "Escape") this.openSettingsModal();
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

    _syncAudioButtonState() {
      if (this.dom.btnToggleAudio) {
        this.dom.btnToggleAudio.textContent = `音效: ${this.audio.enabled ? "开" : "关"}`;
        this.dom.btnToggleAudio.classList.toggle("active", this.audio.enabled);
      }
      if (this.dom.coverAudioTip) {
        this.dom.coverAudioTip.textContent = this.audio.enabled
          ? "🔊 主机触控与动态音效已启用"
          : "🔇 界面与战斗音效已静音";
      }
    }

    _syncMenuModeClass() {
      if (this.dom.stageContainer) {
        this.dom.stageContainer.classList.toggle("menu-mode", this.onCover || this.onCharSelect);
      }
    }

    _setCoverFocus(index, playSfx = false) {
      const btns = this.dom.coverMenuBtns;
      if (!btns || !btns.length) return;
      const total = btns.length;
      const nextIdx = ((index % total) + total) % total;
      const changed = nextIdx !== this.coverMenuIndex;
      this.coverMenuIndex = nextIdx;
      btns.forEach((btn, i) => {
        btn.classList.toggle("focused", i === this.coverMenuIndex);
      });
      if (playSfx && changed) {
        this.audio.playHover();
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
      this.paused = false;
      this.touch.resetState();
      this._hideOverlay();
      this.closeOnlineModal();
      this.dom.charSelectScreen.classList.add("hidden");
      this.dom.coverScreen.classList.remove("hidden");
      this._syncMenuModeClass();
      this._setCoverFocus(0, false);

      // 主菜单背景实时渲染：启动两位街头斗士在霓虹竞技场的无限 AI 演示切磋
      this.applyCharacters(
        "wind_blade",
        "flame_thunder",
        "emp_tower",
        "air_canister",
        ["street_frog", "cyber_hounds", "neon_python"],
        ["toxic_lizard", "street_frog", "cyber_hounds"]
      );
      this.p1.reset();
      this.p2.reset();
      this.ai.reset();
      this.demoAi1.reset();
      this.effects.clear();
      this.projectiles = [];
      this.hitstopTimer = 0;
      this.cutInFreezeTimer = 0;
      this.countdownTimer = 0;
      this.fightBannerTimer = 0;
      this.roundOver = false;
      this._updateCamera(0, true);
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
            const viewingP1 = this.pendingMode !== "pvp" || this.activePickSlot === "p1";
            if (kind === "item") {
              if (viewingP1) this.selectedP1Item = item.id;
              else this.selectedP2Item = item.id;
            } else {
              const queue = viewingP1 ? this.selectedP1Pets : this.selectedP2Pets;
              const existingIdx = queue.indexOf(item.id);
              if (existingIdx >= 0) {
                queue.splice(existingIdx, 1);
              } else if (queue.length < 3) {
                queue.push(item.id);
              } else {
                queue[2] = item.id;
              }
            }
            this._refreshPrepScreenUi(false);
          });
          container.appendChild(btn);
        }
      };
      renderGroup(this.dom.itemOptionGrid, StreetArena.ITEM_LIST, "item");
      renderGroup(this.dom.petOptionGrid, StreetArena.PET_LIST, "pet");
    }

    _ensureThreePets(queue) {
      const result = (queue || []).filter((id) => !!StreetArena.CONFIG.pets[id]).slice(0, 3);
      for (const pet of StreetArena.PET_LIST) {
        if (result.length >= 3) break;
        if (!result.includes(pet.id)) result.push(pet.id);
      }
      return result;
    }

    _buildCharSelectRoster() {
      const grid = this.dom.charRosterGrid;
      if (!grid) return;
      grid.innerHTML = "";
      for (const ch of StreetArena.CHARACTER_LIST) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cs-roster-item";
        btn.setAttribute("data-char-id", ch.id);
        btn.innerHTML = `
          <img class="cs-roster-thumb" src="${ch.portrait}" alt="${ch.name}" />
          <div class="cs-roster-info">
            <div class="r-name">${ch.name}</div>
            <div class="r-sub">${ch.title || ""}</div>
          </div>
          <div class="cs-pick-tags"></div>
        `;
        btn.addEventListener("click", () => {
          const viewingP1 = this.pendingMode !== "pvp" || this.activePickSlot === "p1";
          if (viewingP1) {
            this.selectedP1Char = ch.id;
          } else {
            this.selectedP2Char = ch.id;
          }
          this._refreshPrepScreenUi(true);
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
      if (this.pendingMode === "ai") {
        const chars = StreetArena.CHARACTER_LIST;
        const items = StreetArena.ITEM_LIST;
        const petPool = StreetArena.PET_LIST.map((s) => s.id);
        for (let i = petPool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [petPool[i], petPool[j]] = [petPool[j], petPool[i]];
        }
        this.selectedP2Char = chars[Math.floor(Math.random() * chars.length)].id;
        this.selectedP2Item = items[Math.floor(Math.random() * items.length)].id;
        this.selectedP2Pets = petPool.slice(0, 3);
      }
      this.activePickSlot = "p1";
      this.activePrepTab = "char";
      this.onCover = false;
      this.onCharSelect = true;
      this.paused = false;
      this.touch.resetState();
      this._hideOverlay();
      this.closeOnlineModal();
      this.dom.coverScreen.classList.add("hidden");
      this.dom.charSelectScreen.classList.remove("hidden");
      this._syncMenuModeClass();
      this._refreshPrepScreenUi(true);
    }

    /**
     * 刷新统一备战界面：人物高清特写 + 选斗士 / 选道具 / 选宠物 同屏切换 + 盲选隐藏对面
     */
    _refreshPrepScreenUi(animateHero = false) {
      const isOnline = this.pendingMode === "online";
      const isPvp = this.pendingMode === "pvp";
      const viewingP1 = !isPvp || this.activePickSlot === "p1";

      const modeNames = {
        ai: "1P VS AI · 备战",
        pvp: `双人同屏 · 盲选 (${viewingP1 ? "1P" : "2P"})`,
        training: "训练场 · 备战",
        online: "联机对战 · 备战",
      };
      this.dom.csModePill.textContent = modeNames[this.pendingMode] || "备战";
      this.dom.csSlotTabs.classList.toggle("hidden", !isPvp);
      this.dom.btnCsConfirm.textContent = isOnline
        ? "选好了 · 进入联机大厅"
        : "确认出战 · 3秒开打";

      this.dom.csTabBtns.forEach((tab) => {
        tab.classList.toggle("active", tab.getAttribute("data-cs-slot") === this.activePickSlot);
      });

      this.dom.csPrepTabBtns.forEach((tab) => {
        tab.classList.toggle("active", tab.getAttribute("data-prep-tab") === this.activePrepTab);
      });

      // 切换底部选区面板（斗士 / 道具 / 顺序宠物），上方人物特写始终常驻展示
      this.dom.prepPaneChar.classList.toggle("hidden", this.activePrepTab !== "char");
      this.dom.prepPaneItem.classList.toggle("hidden", this.activePrepTab !== "item");
      this.dom.prepPanePet.classList.toggle("hidden", this.activePrepTab !== "pet");

      const activeCharId = viewingP1 ? this.selectedP1Char : this.selectedP2Char;
      const activeItemId = viewingP1 ? this.selectedP1Item : this.selectedP2Item;
      const activeQueue = viewingP1 ? this.selectedP1Pets : this.selectedP2Pets;
      const ch = StreetArena.CHARACTERS[activeCharId] || StreetArena.CHARACTERS.wind_blade;
      const it = StreetArena.CONFIG.items[activeItemId] || StreetArena.CONFIG.items.emp_tower;

      // 更新高清人物大特写背景与入场动画
      if (this.dom.csHeroPortrait) {
        if (this.dom.csHeroPortrait.getAttribute("src") !== ch.portrait) {
          this.dom.csHeroPortrait.setAttribute("src", ch.portrait);
        }
        if (animateHero) {
          this.dom.csHeroPortrait.classList.remove("pop-in");
          void this.dom.csHeroPortrait.offsetWidth;
          this.dom.csHeroPortrait.classList.add("pop-in");
        }
      }
      if (this.dom.csHeroWatermark) {
        this.dom.csHeroWatermark.textContent = ch.badge;
      }

      // 更新右侧人物情报卡
      const selfLabel = isOnline ? "我方" : viewingP1 ? "1P" : "2P";
      const selfClass = viewingP1 ? "p1" : "p2";
      this.dom.csSelfPill.textContent = `${selfLabel} 出战斗士`;
      this.dom.csSelfPill.classList.toggle("p2", !viewingP1);

      this.dom.csHeroBadge.textContent = ch.badge;
      this.dom.csHeroBadge.style.background = `linear-gradient(135deg, ${ch.colors.primary}, ${ch.colors.secondary})`;
      this.dom.csHeroName.textContent = ch.name;
      this.dom.csHeroTag.textContent = ch.title || "";
      this.dom.csHeroStats.innerHTML = `
        <span class="cs-stat-pill">血量 ${ch.maxHp}</span>
        <span class="cs-stat-pill">移速 ${ch.speedX}</span>
        <span class="cs-stat-pill">普攻 ${ch.normalCombo.length}A</span>
      `;
      this.dom.csHeroSkills.innerHTML = `
        <div class="cs-skill-chip"><span class="sk-type">一技能</span><span class="sk-name">${ch.skill1.shortName}</span></div>
        <div class="cs-skill-chip"><span class="sk-type">二技能</span><span class="sk-name">${ch.skill2.shortName}</span></div>
        <div class="cs-skill-chip ult-chip"><span class="sk-type">终极大招</span><span class="sk-name">${ch.ultimate.shortName}</span></div>
      `;

      // 当前道具与 3 宠物快捷条（点击可直接跳对应页签）
      const petSeq =
        activeQueue.map((id) => StreetArena.CONFIG.pets[id].shortName).join("→") || "待选";
      this.dom.csLoadoutStrip.innerHTML = `
        <button type="button" class="cs-loadout-pill sc" data-jump-tab="item">道具：${it.shortName} ✎</button>
        <button type="button" class="cs-loadout-pill sm" data-jump-tab="pet">宠物：${petSeq} ✎</button>
      `;
      this.dom.csLoadoutStrip.querySelectorAll("[data-jump-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.activePrepTab = btn.getAttribute("data-jump-tab");
          this._refreshPrepScreenUi(false);
        });
      });

      // 1. 斗士列表（盲选：只显示自己编号）
      this.dom.charRosterGrid.querySelectorAll(".cs-roster-item").forEach((el) => {
        const id = el.getAttribute("data-char-id");
        const isSelf = id === activeCharId;
        el.classList.toggle("selected-both", false);
        el.classList.toggle("selected-p1", isSelf && viewingP1);
        el.classList.toggle("selected-p2", isSelf && !viewingP1);
        el.querySelector(".cs-pick-tags").innerHTML = isSelf
          ? `<span class="cs-pick-tag ${selfClass}">${selfLabel}</span>`
          : "";
      });

      // 2. 道具列表（盲选：只显示自己编号）
      this.dom.itemOptionGrid.querySelectorAll(".lo-option-card").forEach((el) => {
        const id = el.getAttribute("data-id");
        const isSelf = id === activeItemId;
        el.classList.toggle("selected-both", false);
        el.classList.toggle("selected-p1", isSelf && viewingP1);
        el.classList.toggle("selected-p2", isSelf && !viewingP1);
        el.querySelector(".cs-pick-tags").innerHTML = isSelf
          ? `<span class="cs-pick-tag ${selfClass}">${selfLabel}</span>`
          : "";
      });

      // 3. 宠物 1→2→3 顺序槽与卡片（盲选：只显示自己的 1号/2号/3号）
      if (this.dom.petOrderSlots) {
        this.dom.petOrderSlots.innerHTML = "";
        for (let idx = 0; idx < 3; idx++) {
          const petId = activeQueue[idx];
          const petSpec = petId ? StreetArena.CONFIG.pets[petId] : null;
          const slotBtn = document.createElement("button");
          slotBtn.type = "button";
          slotBtn.className = `lo-order-slot${petSpec ? "" : " empty"}`;
          slotBtn.innerHTML = `<span class="slot-num">${idx + 1}</span><span>${petSpec ? petSpec.shortName : "空位"}</span>`;
          slotBtn.addEventListener("click", () => {
            if (idx < activeQueue.length) {
              activeQueue.splice(idx, 1);
              this._refreshPrepScreenUi(false);
            }
          });
          this.dom.petOrderSlots.appendChild(slotBtn);
          if (idx < 2) {
            const arrow = document.createElement("span");
            arrow.className = "lo-order-arrow";
            arrow.textContent = "→";
            this.dom.petOrderSlots.appendChild(arrow);
          }
        }
      }

      this.dom.petOptionGrid.querySelectorAll(".lo-option-card").forEach((el) => {
        const id = el.getAttribute("data-id");
        const activeOrd = activeQueue.indexOf(id);
        const isSelf = activeOrd >= 0;
        el.classList.toggle("selected-both", false);
        el.classList.toggle("selected-p1", isSelf && viewingP1);
        el.classList.toggle("selected-p2", isSelf && !viewingP1);
        el.querySelector(".cs-pick-tags").innerHTML = isSelf
          ? `<span class="cs-pick-tag ord">${activeOrd + 1}号</span>`
          : "";
      });
    }

    applyCharacters(
      p1CharId,
      p2CharId,
      p1ItemId = this.selectedP1Item,
      p2ItemId = this.selectedP2Item,
      p1PetIds = this.selectedP1Pets,
      p2PetIds = this.selectedP2Pets
    ) {
      const c1 = StreetArena.CHARACTERS[p1CharId] || StreetArena.CHARACTERS.wind_blade;
      const c2 = StreetArena.CHARACTERS[p2CharId] || StreetArena.CHARACTERS.flame_thunder;
      const arena = StreetArena.CONFIG.arena;
      const centerX = (arena.xMin + arena.xMax) * 0.5;
      const midY = (arena.yMin + arena.yMax) * 0.5;
      const spawnOffset = arena.spawnOffsetX || 240;

      this.p1 = new StreetArena.Fighter("p1", c1, centerX - spawnOffset, midY, 1, p1ItemId, p1PetIds);
      this.p2 = new StreetArena.Fighter("p2", c2, centerX + spawnOffset, midY, -1, p2ItemId, p2PetIds);
      this.fighters = [this.p1, this.p2];
    }

    confirmLoadoutAndStart() {
      this.selectedP1Pets = this._ensureThreePets(this.selectedP1Pets);
      this.selectedP2Pets = this._ensureThreePets(this.selectedP2Pets);
      if (this.pendingMode === "online") {
        this.openOnlineModal();
        const myChar = StreetArena.CHARACTERS[this.selectedP1Char];
        const myItem = StreetArena.CONFIG.items[this.selectedP1Item];
        const petSeq = this.selectedP1Pets
          .map((id) => StreetArena.CONFIG.pets[id].shortName)
          .join("→");
        this._setOnlineStatus(
          `出战配置：${myChar.name} + 道具(${myItem.shortName}) + 宠物(${petSeq})。请建房、加房或快速匹配！`,
          false
        );
        return;
      }
      this.applyCharacters(
        this.selectedP1Char,
        this.selectedP2Char,
        this.selectedP1Item,
        this.selectedP2Item,
        this.selectedP1Pets,
        this.selectedP2Pets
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
      this.dom.coverScreen.classList.add("hidden");
      this.dom.charSelectScreen.classList.add("hidden");
      this._syncMenuModeClass();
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
      this.timeLeft = StreetArena.CONFIG.combat.roundDuration;
      this.countdownTimer = 3.0; // 每局开战前 3 秒倒计时（3 -> 2 -> 1 -> FIGHT!）
      this.lastCountdownInt = 4;
      this.fightBannerTimer = 0;
      this.net.resetMatchCounters();

      if (this.mode === "training") {
        this.p1.energy = StreetArena.CONFIG.combat.maxEnergy;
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
     * 更新摄影机：结合左右黑边收窄有效视野，让操控角色保持在镜头中心并严格锁边
     */
    _updateCamera(dt, instant = false) {
      const cfg = StreetArena.CONFIG;
      const arena = cfg.arena;
      const camCfg = cfg.camera;
      const isCoverDemo = this.onCover;
      if (dt > 0 && this.cameraZoomPunch > 0) {
        this.cameraZoomPunch *= Math.exp(-15 * dt);
        if (this.cameraZoomPunch < 0.001) this.cameraZoomPunch = 0;
      }
      const minFullZoom = this.canvas.width / arena.worldWidth + 0.04;
      const baseZoom = isCoverDemo ? Math.max(1.18, minFullZoom) : camCfg.zoom;
      const zoom = baseZoom + (isCoverDemo ? 0 : this.cameraZoomPunch);
      const maskW = isCoverDemo ? 0 : camCfg.sideMaskWidth || 0;
      const activeScreenW = Math.max(320, this.canvas.width - maskW * 2);
      const viewW = activeScreenW / zoom;
      const viewH = this.canvas.height / zoom;
      const maxCamX = Math.max(0, arena.worldWidth - viewW);
      const maxCamY = Math.max(0, arena.worldHeight - viewH);

      // 决定镜头追踪目标：封面实景演示追踪双方中点偏右展示庭院；单人/训练/联机锁定自己角色居中
      let focusX;
      let focusY;
      let focusZ;
      if (isCoverDemo) {
        focusX = (this.p1.x + this.p2.x) * 0.5 - 35;
        focusY = (this.p1.y + this.p2.y) * 0.5 - 36;
        focusZ = Math.max(this.p1.z, this.p2.z) * 0.35;
      } else if (this.mode === "pvp") {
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
        focusY - focusZ * camCfg.airFollowRatio - (isCoverDemo ? 72 : camCfg.verticalBias) - viewH * 0.5;

      const targetX = Math.max(0, Math.min(maxCamX, rawTargetX));
      const targetY = Math.max(0, Math.min(maxCamY, rawTargetY));

      this.camera.zoom = zoom;
      if (instant || dt <= 0) {
        this.camera.x = targetX;
        this.camera.y = targetY;
      } else {
        const smooth = isCoverDemo ? 3.2 : camCfg.smoothSpeed;
        const lerp = 1 - Math.exp(-smooth * dt);
        this.camera.x += (targetX - this.camera.x) * lerp;
        this.camera.y += (targetY - this.camera.y) * lerp;
      }

      // 最终二次钳制，确保有效视野内贴合地图边缘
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
        if (d.itemName && fighter.itemSpec) d.itemName.textContent = fighter.itemSpec.shortName;
        if (d.petName && fighter.petSpec) d.petName.textContent = fighter.petSpec.shortName;
      };
      bindInfo(this.p1, this.dom.p1);
      bindInfo(this.p2, this.dom.p2);
    }

    triggerUltimateCutIn(fighter, ultSpec) {
      if (this.onCover) return;
      this.cutInFreezeTimer = ultSpec.cutInDuration;
      this.effects.triggerCutIn(fighter, ultSpec.cutInText, ultSpec.color, ultSpec.cutInDuration);
      if (this.audio) this.audio.playUltimateBoom();
    }

    checkMeleeHit(attacker, defender, hitbox, hitInfo) {
      if (attacker.currentHitTargets.has(defender)) return false;
      if (!boxesIntersect25D(hitbox, defender.getHurtbox())) return false;

      const landed = defender.receiveHit(attacker, hitInfo, this);
      if (landed) {
        attacker.currentHitTargets.add(defender);
        attacker.registerComboHit();
        if (hitInfo.energyGain > 0) {
          attacker.gainEnergy(hitInfo.energyGain);
        }
        this.hitstopTimer = Math.max(this.hitstopTimer, hitInfo.hitstop || 0);
        this.effects.addShake(hitInfo.shake || 4, 0.14);
        const tier =
          typeof hitInfo.hitTier === "number"
            ? hitInfo.hitTier
            : (hitInfo.damage || 0) >= 38 || (hitInfo.shake || 0) >= 8 || (hitInfo.hitstop || 0) >= 0.085
            ? 2
            : (hitInfo.hitstop || 0) >= 0.055 || (hitInfo.shake || 0) >= 5
            ? 1
            : 0;
        if (!this.onCover) {
          if (tier >= 2) {
            this.cameraZoomPunch = Math.min(0.06, this.cameraZoomPunch + 0.036);
          } else if (tier === 1 && (hitInfo.hitstop || 0) >= 0.07) {
            this.cameraZoomPunch = Math.min(0.05, this.cameraZoomPunch + 0.018);
          }
        }
        if (this.audio && !this.onCover) {
          this.audio.playHit(tier);
        }
      }
      return landed;
    }

    triggerProjectileExplosion(proj, ex) {
      const target = proj.owner === this.p1 ? this.p2 : this.p1;
      const hb = {
        x1: proj.x - ex.width * 0.5,
        x2: proj.x + ex.width * 0.5,
        y: proj.y,
        depthY: ex.depthY,
        minZ: proj.z + ex.minZ,
        maxZ: proj.z + ex.maxZ,
      };
      if (!boxesIntersect25D(hb, target.getHurtbox())) return;
      const landed = target.receiveHit(
        proj.owner,
        {
          damage: ex.damage,
          hitstun: ex.hitstun,
          knockbackX: ex.knockbackX,
          launchZ: ex.launchZ,
          hitstop: 0.055,
          shake: ex.shake || 10,
          sweepGround: true,
          sparkColor: proj.spec.accentColor,
        },
        this
      );
      if (landed) {
        proj.owner.registerComboHit();
        if (proj.energyGainOnHit > 0 && !proj.energyGroup.granted) {
          proj.energyGroup.granted = true;
          proj.owner.gainEnergy(proj.energyGainOnHit);
        }
        if (this.audio && !this.onCover) {
          this.audio.playHit(true);
        }
      }
    }

    _stepCoverDemo(dt) {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
        this.effects.update(dt);
        this._updateCamera(dt);
        return;
      }

      // 保持双人无限切磋，不触发大招全屏遮挡菜单，血量低于阈值自动回满
      this.p1.energy = Math.min(2, this.p1.energy);
      this.p2.energy = Math.min(2, this.p2.energy);
      if (this.p1.hp < this.p1.maxHp * 0.45) this.p1.hp = this.p1.maxHp;
      if (this.p2.hp < this.p2.maxHp * 0.45) this.p2.hp = this.p2.maxHp;
      if (this.p1.petIndex >= this.p1.petQueue.length && this.p1.state !== "pet") {
        this.p1.petIndex = 0;
        this.p1.petCharges = this.p1.petQueue.length;
      }
      if (this.p2.petIndex >= this.p2.petQueue.length && this.p2.state !== "pet") {
        this.p2.petIndex = 0;
        this.p2.petCharges = this.p2.petQueue.length;
      }

      const cmd1 = this.demoAi1.getCommands(dt, this.p1, this.p2, this);
      const cmd2 = this.ai.getCommands(dt, this.p2, this.p1, this);
      cmd1.ultimate = false;
      cmd2.ultimate = false;

      this.p1.update(dt, cmd1, this.p2, this);
      this.p2.update(dt, cmd2, this.p1, this);

      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const proj = this.projectiles[i];
        proj.update(dt, this.effects, this);
        if (!proj.alive) {
          this.projectiles.splice(i, 1);
          continue;
        }
        const target = proj.owner === this.p1 ? this.p2 : this.p1;
        if (proj.canHit(target) && boxesIntersect25D(proj.getHitbox(), target.getHurtbox())) {
          const curHitIdx = proj.hitCounts.get(target) || 0;
          const isFinalProjHit = !!(proj.spec.multiHitInterval && curHitIdx >= (proj.spec.maxHits || 3) - 1);
          const landed = target.receiveHit(
            proj.owner,
            {
              damage: proj.spec.damage,
              hitstun: proj.spec.hitstun,
              knockbackX: isFinalProjHit && proj.spec.finalHitKnockbackX ? proj.spec.finalHitKnockbackX : proj.spec.knockbackX,
              launchZ: isFinalProjHit && proj.spec.finalHitLaunchZ ? proj.spec.finalHitLaunchZ : proj.spec.launchZ,
              hitstop: proj.spec.hitstop,
              shake: proj.spec.shake,
              sweepGround: proj.spec.sweepGround,
              ignoreProtection: proj.spec.ignoreProtection && !isFinalProjHit,
              ignoreSuperArmor: !!proj.spec.ignoreSuperArmor,
              sparkColor: proj.spec.accentColor,
            },
            this
          );
          if (landed) {
            proj.markHit(target);
            proj.owner.registerComboHit();
            if (isFinalProjHit && proj.spec.finalHitLaunchZ) {
              this.effects.spawnRing(target.x, target.y, target.z + 32, 138, proj.spec.accentColor, 0.48, 0.36);
              this.effects.spawnHitSparks(target.x, target.y, target.z + 48, proj.spec.accentColor, 22);
            }
            if (proj.spec.appliesShadowMark && proj.owner.applyShadowMark) {
              proj.owner.applyShadowMark(target, this);
            }
            if (proj.spec.pullStrength) {
              target.x += (proj.x - target.x) * proj.spec.pullStrength;
              target.y += (proj.y - target.y) * proj.spec.pullStrength;
              target.clampToArena();
            }
            this.hitstopTimer = Math.max(this.hitstopTimer, proj.spec.hitstop || 0.04);
            this.effects.addShake(Math.min(5, proj.spec.shake || 4), 0.12);
            if (!proj.spec.pierce) {
              proj.explode(this.effects, this);
              this.projectiles.splice(i, 1);
            }
          }
        }
      }

      this.effects.update(dt);
      this._updateCamera(dt);
    }

    _loop(timestamp) {
      if (!this.lastTimestamp) this.lastTimestamp = timestamp;
      const elapsed = Math.min(0.05, (timestamp - this.lastTimestamp) / 1000);
      this.lastTimestamp = timestamp;

      if (this.onCover) {
        this.accumulator += elapsed;
        while (this.accumulator >= this.fixedDt) {
          this._stepCoverDemo(this.fixedDt);
          this.accumulator -= this.fixedDt;
        }
      } else if (!this.onCharSelect && !this.paused) {
        this.accumulator += elapsed;
        while (this.accumulator >= this.fixedDt) {
          this._step(this.fixedDt, timestamp);
          this.accumulator -= this.fixedDt;
        }
      }

      this.renderer.render(this, elapsed);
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
            this.input.getPlayerCommands(StreetArena.CONFIG.keys.p1),
            this.input.getPlayerCommands(StreetArena.CONFIG.keys.p2),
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
        const curInt = Math.ceil(this.countdownTimer);
        if (curInt !== this.lastCountdownInt && curInt > 0) {
          this.lastCountdownInt = curInt;
          if (this.audio && !this.onCover) this.audio.playCountdown(false);
        }
        this.countdownTimer = Math.max(0, this.countdownTimer - dt);
        if (this.countdownTimer <= 0) {
          this.lastCountdownInt = 0;
          this.fightBannerTimer = 0.7;
          this.effects.addShake(5, 0.14);
          if (this.audio && !this.onCover) this.audio.playCountdown(true);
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

      // 终极大招特写期间定格场景，仅更新特效计时
      if (this.cutInFreezeTimer > 0) {
        this.cutInFreezeTimer = Math.max(0, this.cutInFreezeTimer - dt);
        this.effects.update(dt);
        this._maybeBroadcastSnapshot(dt);
        this.input.endFrame();
        this.touch.endFrame();
        return;
      }

      // 打击顿帧（Hitstop）：冻结角色动作帧，同时让特效与镜头微震拉近实时响应，拉满卡肉顿挫感
      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
        this.effects.update(dt);
        this._updateCamera(dt);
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
        escape: false,
        item: false,
        pet: false,
        consume: () => {},
      };

      const cmd1 = this.roundOver
        ? emptyCmd
        : mergeCommands(
            this.input.getPlayerCommands(StreetArena.CONFIG.keys.p1),
            this.touch.getCommands()
          );

      let cmd2 = emptyCmd;
      if (!this.roundOver) {
        if (this.mode === "online" && this.net.role === "p1") {
          cmd2 = this.net.getRemoteGuestCommands();
        } else if (this.mode === "pvp") {
          cmd2 = this.input.getPlayerCommands(StreetArena.CONFIG.keys.p2);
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

      // 飞行道具更新与命中检测（支持多段吸附、扇形齐射与二次爆燃）
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const proj = this.projectiles[i];
        proj.update(dt, this.effects, this);
        if (!proj.alive) {
          this.projectiles.splice(i, 1);
          continue;
        }

        const target = proj.owner === this.p1 ? this.p2 : this.p1;
        if (proj.canHit(target) && boxesIntersect25D(proj.getHitbox(), target.getHurtbox())) {
          const curHitIdx = proj.hitCounts.get(target) || 0;
          const isFinalProjHit = !!(proj.spec.multiHitInterval && curHitIdx >= (proj.spec.maxHits || 3) - 1);
          const landed = target.receiveHit(
            proj.owner,
            {
              damage: proj.spec.damage,
              hitstun: proj.spec.hitstun,
              knockbackX: isFinalProjHit && proj.spec.finalHitKnockbackX ? proj.spec.finalHitKnockbackX : proj.spec.knockbackX,
              launchZ: isFinalProjHit && proj.spec.finalHitLaunchZ ? proj.spec.finalHitLaunchZ : proj.spec.launchZ,
              hitstop: proj.spec.hitstop,
              shake: proj.spec.shake,
              sweepGround: proj.spec.sweepGround,
              ignoreProtection: proj.spec.ignoreProtection && !isFinalProjHit,
              ignoreSuperArmor: !!proj.spec.ignoreSuperArmor,
              sparkColor: proj.spec.accentColor,
            },
            this
          );

          if (landed) {
            proj.markHit(target);
            proj.owner.registerComboHit();
            if (isFinalProjHit && proj.spec.finalHitLaunchZ) {
              this.effects.spawnRing(target.x, target.y, target.z + 32, 138, proj.spec.accentColor, 0.48, 0.36);
              this.effects.spawnHitSparks(target.x, target.y, target.z + 48, proj.spec.accentColor, 22);
            }
            if (proj.spec.appliesShadowMark && proj.owner.applyShadowMark) {
              proj.owner.applyShadowMark(target, this);
            }
            if (proj.energyGainOnHit > 0 && !proj.energyGroup.granted) {
              proj.energyGroup.granted = true;
              proj.owner.gainEnergy(proj.energyGainOnHit);
            }
            if (proj.spec.pullStrength) {
              target.x += (proj.x - target.x) * proj.spec.pullStrength;
              target.y += (proj.y - target.y) * proj.spec.pullStrength;
              target.clampToArena();
            }
            const hitstopDur = isFinalProjHit && proj.spec.finalHitstop ? proj.spec.finalHitstop : (proj.spec.hitstop || 0.05);
            this.hitstopTimer = Math.max(this.hitstopTimer, hitstopDur);
            this.effects.addShake(isFinalProjHit ? (proj.spec.shake || 7) + 4 : (proj.spec.shake || 7), isFinalProjHit ? 0.22 : 0.16);
            if (this.audio && !this.onCover) {
              const pTier = isFinalProjHit ? 2 : (proj.spec.damage || 0) >= 38 || (proj.spec.shake || 0) >= 8 ? 1 : 0;
              this.audio.playHit(pTier);
            }
            if (!proj.spec.pierce) {
              proj.explode(this.effects, this);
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

      d.energyOrbs.forEach((orb, idx) => {
        orb.classList.toggle("filled", idx < fighter.energy);
      });

      d.combo.textContent = fighter.comboCount >= 2 ? `${fighter.comboCount} HIT!` : "";

      const escapeCost = StreetArena.CONFIG.combat.escapeEnergyCost || 1;
      if (fighter.escapeCd > 0) {
        d.escapeBadge.textContent = `脱身 ${Math.ceil(fighter.escapeCd)}s`;
        d.escapeBadge.classList.add("cooling");
      } else if (fighter.energy < escapeCost) {
        d.escapeBadge.textContent = "脱身 缺豆";
        d.escapeBadge.classList.add("cooling");
      } else {
        d.escapeBadge.textContent = "脱身 就绪";
        d.escapeBadge.classList.remove("cooling");
      }

      this._setMask(d.skill1Mask, fighter.skill1Cd);
      this._setMask(d.skill2Mask, fighter.skill2Cd);

      // 一技能 1 秒高亮窗口（苍岚）、5 秒燃焰强化态（赤焰）、影标背后瞬移斩（影牙）& 5 秒爆体真身（磐岳）
      const enhanceActive = fighter.skill1EnhanceTimer > 0;
      const flameActive = fighter.flameBuffTimer > 0;
      const shadowMarkActive = fighter.shadowMarkTimer > 0 && !!fighter.config.shadowBackSlash;
      const burstModeActive = fighter.burstModeTimer > 0;
      const burstS2Active =
        burstModeActive &&
        fighter.burstSkill2Charges > 0 &&
        !!(fighter.config.skill2 && fighter.config.skill2.burstSlash);
      const hasFollowUp = !!(fighter.config.skill1 && fighter.config.skill1.followUpAttack);
      const hasEnhancedS1 = !!(fighter.config.skill1 && fighter.config.skill1.enhancedShortName);
      const hasEnhancedS2 = !!(fighter.config.skill2 && fighter.config.skill2.enhancedProjectile);
      if (d.attackSlot) {
        d.attackSlot.classList.toggle("enhanced", enhanceActive && hasFollowUp);
        d.attackSlot.classList.toggle("flame-enhanced", flameActive);
        d.attackSlot.classList.toggle("shadow-enhanced", shadowMarkActive);
        d.attackSlot.classList.toggle("burst-enhanced", burstModeActive);
      }
      if (d.attackName) {
        d.attackName.textContent = shadowMarkActive
          ? "背刺瞬斩!"
          : enhanceActive && hasFollowUp
          ? "突进斩!"
          : burstModeActive
          ? "长剑普攻"
          : flameActive
          ? "速攻🔥"
          : "普攻";
      }
      if (d.skill1Slot) {
        d.skill1Slot.classList.toggle("flame-enhanced", flameActive && hasEnhancedS1 && fighter.skill1Cd <= 0);
      }
      if (d.skill1Name) {
        d.skill1Name.textContent =
          flameActive && hasEnhancedS1 ? fighter.config.skill1.enhancedShortName : fighter.config.skill1.shortName;
      }
      if (d.skill2Slot) {
        d.skill2Slot.classList.toggle("enhanced", enhanceActive && hasEnhancedS2 && fighter.skill2Cd <= 0);
        d.skill2Slot.classList.toggle("burst-enhanced", burstS2Active);
      }
      if (d.skill2Name) {
        d.skill2Name.textContent = burstS2Active
          ? `${fighter.config.skill2.burstShortName || "跨Y巨斩"}×${fighter.burstSkill2Charges}`
          : enhanceActive && hasEnhancedS2 && fighter.config.skill2.enhancedShortName
          ? fighter.config.skill2.enhancedShortName
          : fighter.config.skill2.shortName;
      }
      if (fighter.escapeCd > 0.05) {
        this._setMask(d.escapeMask, fighter.escapeCd);
      } else if (fighter.energy < escapeCost) {
        d.escapeMask.textContent = "缺豆";
        d.escapeMask.classList.add("visible");
      } else {
        d.escapeMask.classList.remove("visible");
      }
      this._setMask(d.itemMask, fighter.itemCd);
      this._setMask(d.petMask, fighter.petCd);
      if (d.petName) {
        const nextPet = fighter.getNextPetSpec ? fighter.getNextPetSpec() : fighter.petSpec;
        d.petName.textContent = nextPet ? nextPet.shortName : "无";
      }
      if (d.petCharges) {
        d.petCharges.textContent = String(fighter.petCharges);
      }

      const ultReady = fighter.energy >= fighter.config.ultimate.energyCost;
      d.ultSlot.classList.toggle("ready", ultReady);
      d.ultSlot.classList.toggle("flame-enhanced", flameActive && ultReady);
      if (d.ultName) {
        d.ultName.textContent =
          flameActive && fighter.config.ultimate.enhancedShortName
            ? fighter.config.ultimate.enhancedShortName
            : fighter.config.ultimate.shortName;
      }
      if (!ultReady) {
        d.ultMask.textContent = `${fighter.energy}/${fighter.config.ultimate.energyCost}`;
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
    StreetArena.instance = new Game();
  });
})(window);

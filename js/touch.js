(function (global) {
  const StreetArena = (global.StreetArena = global.StreetArena || {});

  /**
   * 移动端多点触控控制器（360°虚拟摇杆 + 街机扇形技能轮盘）
   * 同时支持手机多点触摸与桌面鼠标点击测试
   */
  class TouchController {
    constructor() {
      this.enabled = false;
      this.moveX = 0;
      this.moveY = 0;

      // 摇杆状态
      this.joyPointerId = null;
      this.joyCenterX = 0;
      this.joyCenterY = 0;
      this.joyMaxRadius = 46;
      this.deadzone = 0.16;

      // 按键缓冲与持续按住状态
      this.heldButtons = new Set();
      this.bufferTimers = {
        attack: 0,
        skill1: 0,
        skill2: 0,
        ultimate: 0,
        item: 0,
        pet: 0,
      };
      this.justPressedEscape = false;
      this.bufferWindow = 0.16;
      this.holdAttackRepeatTimer = 0;

      this.dom = {
        root: document.getElementById("mobileControls"),
        joyZone: document.getElementById("touchJoyZone"),
        joyBase: document.getElementById("touchJoyBase"),
        joyKnob: document.getElementById("touchJoyKnob"),
        btnAttack: document.getElementById("touchBtnAttack"),
        attackLabel: document.querySelector("#touchBtnAttack .t-label"),
        btnSkill1: document.getElementById("touchBtnSkill1"),
        btnSkill2: document.getElementById("touchBtnSkill2"),
        btnUlt: document.getElementById("touchBtnUlt"),
        btnEscape: document.getElementById("touchBtnEscape"),
        btnItem: document.getElementById("touchBtnItem"),
        btnPet: document.getElementById("touchBtnPet"),
        skill1Name: document.getElementById("touchSkill1Name"),
        skill1Mask: document.getElementById("touchSkill1Mask"),
        skill2Name: document.getElementById("touchSkill2Name"),
        skill2Mask: document.getElementById("touchSkill2Mask"),
        ultName: document.getElementById("touchUltName"),
        ultMask: document.getElementById("touchUltMask"),
        escapeMask: document.getElementById("touchEscapeMask"),
        itemName: document.getElementById("touchItemName"),
        itemMask: document.getElementById("touchItemMask"),
        petName: document.getElementById("touchPetName"),
        petMask: document.getElementById("touchPetMask"),
        petCharges: document.getElementById("touchPetCharges"),
      };

      this._bindEvents();
      this.setEnabled(this.detectTouchDevice());
    }

    detectTouchDevice() {
      return (
        "ontouchstart" in window ||
        navigator.maxTouchPoints > 0 ||
        window.innerWidth <= 920
      );
    }

    setEnabled(flag) {
      this.enabled = !!flag;
      if (this.dom.root) {
        this.dom.root.classList.toggle("active", this.enabled);
      }
      if (!this.enabled) {
        this.resetState();
      }
    }

    resetState() {
      this.joyPointerId = null;
      this.moveX = 0;
      this.moveY = 0;
      this.heldButtons.clear();
      this.justPressedEscape = false;
      for (const k of Object.keys(this.bufferTimers)) {
        this.bufferTimers[k] = 0;
      }
      if (this.dom.joyKnob) {
        this.dom.joyKnob.style.transform = "translate(-50%, -50%)";
      }
      if (this.dom.joyBase) {
        this.dom.joyBase.classList.remove("dragging");
      }
    }

    _bindEvents() {
      const joyZone = this.dom.joyZone;
      if (joyZone) {
        joyZone.addEventListener("pointerdown", (e) => {
          if (this.joyPointerId !== null) return;
          e.preventDefault();
          joyZone.setPointerCapture(e.pointerId);
          this.joyPointerId = e.pointerId;
          const rect = this.dom.joyBase.getBoundingClientRect();
          this.joyCenterX = rect.left + rect.width * 0.5;
          this.joyCenterY = rect.top + rect.height * 0.5;
          this.joyMaxRadius = Math.max(34, rect.width * 0.38);
          this.dom.joyBase.classList.add("dragging");
          this._updateJoystickFromPoint(e.clientX, e.clientY);
        });

        joyZone.addEventListener("pointermove", (e) => {
          if (e.pointerId !== this.joyPointerId) return;
          e.preventDefault();
          this._updateJoystickFromPoint(e.clientX, e.clientY);
        });

        const endJoy = (e) => {
          if (e.pointerId !== this.joyPointerId) return;
          this.joyPointerId = null;
          this.moveX = 0;
          this.moveY = 0;
          this.dom.joyKnob.style.transform = "translate(-50%, -50%)";
          this.dom.joyBase.classList.remove("dragging");
        };
        joyZone.addEventListener("pointerup", endJoy);
        joyZone.addEventListener("pointercancel", endJoy);
      }

      this._bindActionBtn(this.dom.btnAttack, "attack");
      this._bindActionBtn(this.dom.btnSkill1, "skill1");
      this._bindActionBtn(this.dom.btnSkill2, "skill2");
      this._bindActionBtn(this.dom.btnUlt, "ultimate");
      this._bindActionBtn(this.dom.btnEscape, "escape");
      this._bindActionBtn(this.dom.btnItem, "item");
      this._bindActionBtn(this.dom.btnPet, "pet");
    }

    _updateJoystickFromPoint(clientX, clientY) {
      const dx = clientX - this.joyCenterX;
      const dy = clientY - this.joyCenterY;
      const dist = Math.hypot(dx, dy);
      const maxR = this.joyMaxRadius;
      const clamped = Math.min(dist, maxR);
      const angle = Math.atan2(dy, dx);

      const offsetX = Math.cos(angle) * clamped;
      const offsetY = Math.sin(angle) * clamped;
      this.dom.joyKnob.style.transform = `translate(calc(-50% + ${offsetX.toFixed(1)}px), calc(-50% + ${offsetY.toFixed(1)}px))`;

      const ratio = clamped / maxR;
      if (ratio < this.deadzone) {
        this.moveX = 0;
        this.moveY = 0;
      } else {
        this.moveX = Math.cos(angle) * ratio;
        this.moveY = Math.sin(angle) * ratio;
      }
    }

    _bindActionBtn(el, action) {
      if (!el) return;
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        el.classList.add("pressed");
        this.heldButtons.add(action);
        if (action === "escape") {
          this.justPressedEscape = true;
        } else {
          this.bufferTimers[action] = this.bufferWindow;
        }
      });

      const release = () => {
        el.classList.remove("pressed");
        this.heldButtons.delete(action);
      };
      el.addEventListener("pointerup", release);
      el.addEventListener("pointercancel", release);
    }

    update(dt) {
      for (const k of Object.keys(this.bufferTimers)) {
        if (this.bufferTimers[k] > 0) {
          this.bufferTimers[k] = Math.max(0, this.bufferTimers[k] - dt);
        }
      }

      // 移动端按住普攻键可平滑连打 4 段普攻（街机连击手感）
      if (this.heldButtons.has("attack")) {
        this.holdAttackRepeatTimer -= dt;
        if (this.holdAttackRepeatTimer <= 0) {
          this.bufferTimers.attack = this.bufferWindow;
          this.holdAttackRepeatTimer = 0.14;
        }
      } else {
        this.holdAttackRepeatTimer = 0;
      }
    }

    endFrame() {
      this.justPressedEscape = false;
    }

    getCommands() {
      if (!this.enabled) {
        return {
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
      }
      return {
        moveX: this.moveX,
        moveY: this.moveY,
        attack: this.bufferTimers.attack > 0,
        skill1: this.bufferTimers.skill1 > 0,
        skill2: this.bufferTimers.skill2 > 0,
        ultimate: this.bufferTimers.ultimate > 0,
        escape: this.justPressedEscape,
        item: this.bufferTimers.item > 0,
        pet: this.bufferTimers.pet > 0,
        consume: (action) => {
          if (action in this.bufferTimers) {
            this.bufferTimers[action] = 0;
          }
        },
      };
    }

    /**
     * 将当前控制斗士的技能名称、冷却、满豆与可脱身状态同步到移动端按键
     */
    syncHud(fighter) {
      if (!this.enabled || !fighter) return;
      const enhanceActive = fighter.skill1EnhanceTimer > 0;
      const flameActive = fighter.flameBuffTimer > 0;
      const shadowMarkActive = fighter.shadowMarkTimer > 0 && !!fighter.config.shadowBackSlash;
      const hasFollowUp = !!(fighter.config.skill1 && fighter.config.skill1.followUpAttack);
      const hasEnhancedS1 = !!(fighter.config.skill1 && fighter.config.skill1.enhancedShortName);
      const hasEnhancedS2 = !!(fighter.config.skill2 && fighter.config.skill2.enhancedProjectile);

      const burstModeActive = fighter.burstModeTimer > 0;
      const burstS2Active =
        burstModeActive &&
        fighter.burstSkill2Charges > 0 &&
        !!(fighter.config.skill2 && fighter.config.skill2.burstSlash);
      this.dom.skill1Name.textContent =
        flameActive && hasEnhancedS1 ? fighter.config.skill1.enhancedShortName : fighter.config.skill1.shortName;
      this.dom.skill2Name.textContent = burstS2Active
        ? `${fighter.config.skill2.burstShortName || "跨Y巨斩"}×${fighter.burstSkill2Charges}`
        : enhanceActive && hasEnhancedS2 && fighter.config.skill2.enhancedShortName
        ? fighter.config.skill2.enhancedShortName
        : fighter.config.skill2.shortName;
      this.dom.ultName.textContent =
        flameActive && fighter.config.ultimate.enhancedShortName
          ? fighter.config.ultimate.enhancedShortName
          : fighter.config.ultimate.shortName;
      if (this.dom.btnAttack) {
        this.dom.btnAttack.classList.toggle("enhanced", enhanceActive && hasFollowUp);
        this.dom.btnAttack.classList.toggle("flame-enhanced", flameActive);
        this.dom.btnAttack.classList.toggle("shadow-enhanced", shadowMarkActive);
        this.dom.btnAttack.classList.toggle("burst-enhanced", burstModeActive);
      }
      if (this.dom.attackLabel) {
        this.dom.attackLabel.textContent = shadowMarkActive
          ? "背刺瞬斩!"
          : enhanceActive && hasFollowUp
          ? "突进斩!"
          : burstModeActive
          ? "长剑普攻"
          : flameActive
          ? "速攻🔥"
          : "普攻";
      }
      if (this.dom.btnSkill1) {
        this.dom.btnSkill1.classList.toggle("flame-enhanced", flameActive && hasEnhancedS1 && fighter.skill1Cd <= 0);
      }
      if (this.dom.btnSkill2) {
        this.dom.btnSkill2.classList.toggle("enhanced", enhanceActive && hasEnhancedS2 && fighter.skill2Cd <= 0);
        this.dom.btnSkill2.classList.toggle("burst-enhanced", burstS2Active);
      }
      if (this.dom.itemName && fighter.itemSpec) {
        this.dom.itemName.textContent = fighter.itemSpec.shortName;
      }
      if (this.dom.petName) {
        const nextPet = fighter.getNextPetSpec ? fighter.getNextPetSpec() : fighter.petSpec;
        this.dom.petName.textContent = nextPet ? nextPet.shortName : "已用完";
      }

      const escapeCost = (StreetArena.CONFIG && StreetArena.CONFIG.combat.escapeEnergyCost) || 1;
      this._setMask(this.dom.skill1Mask, fighter.skill1Cd);
      this._setMask(this.dom.skill2Mask, fighter.skill2Cd);
      if (fighter.escapeCd > 0.05) {
        this._setMask(this.dom.escapeMask, fighter.escapeCd);
      } else if (fighter.energy < escapeCost) {
        this.dom.escapeMask.textContent = "缺豆";
        this.dom.escapeMask.classList.add("visible");
      } else {
        this.dom.escapeMask.classList.remove("visible");
      }
      this._setMask(this.dom.itemMask, fighter.itemCd);
      this._setMask(this.dom.petMask, fighter.petCd);

      if (this.dom.petCharges) {
        this.dom.petCharges.textContent = `×${fighter.petCharges}`;
      }
      if (this.dom.btnPet) {
        this.dom.btnPet.classList.toggle("empty", fighter.petCharges <= 0);
      }

      const ultReady = fighter.energy >= fighter.config.ultimate.energyCost;
      this.dom.btnUlt.classList.toggle("ready", ultReady);
      this.dom.btnUlt.classList.toggle("flame-enhanced", flameActive && ultReady);
      if (!ultReady) {
        this.dom.ultMask.textContent = `${fighter.energy}/${fighter.config.ultimate.energyCost}`;
        this.dom.ultMask.classList.add("visible");
      } else {
        this.dom.ultMask.classList.remove("visible");
      }

      this.dom.btnEscape.classList.toggle("urgent", fighter.canEscape());
    }

    _setMask(el, cd) {
      if (!el) return;
      if (cd > 0.05) {
        el.textContent = Math.ceil(cd).toString();
        el.classList.add("visible");
      } else {
        el.classList.remove("visible");
      }
    }
  }

  StreetArena.TouchController = TouchController;
})(window);

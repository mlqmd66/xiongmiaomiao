(function (global) {
  const NinjaGame = (global.NinjaGame = global.NinjaGame || {});

  /**
   * 移动端多点触控控制器（虚拟摇杆 + 火影手游风格扇形技能轮盘）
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
        scroll: 0,
        summon: 0,
      };
      this.justPressedSub = false;
      this.bufferWindow = 0.16;
      this.holdAttackRepeatTimer = 0;

      this.dom = {
        root: document.getElementById("mobileControls"),
        joyZone: document.getElementById("touchJoyZone"),
        joyBase: document.getElementById("touchJoyBase"),
        joyKnob: document.getElementById("touchJoyKnob"),
        btnAttack: document.getElementById("touchBtnAttack"),
        btnSkill1: document.getElementById("touchBtnSkill1"),
        btnSkill2: document.getElementById("touchBtnSkill2"),
        btnUlt: document.getElementById("touchBtnUlt"),
        btnSub: document.getElementById("touchBtnSub"),
        btnScroll: document.getElementById("touchBtnScroll"),
        btnSummon: document.getElementById("touchBtnSummon"),
        skill1Name: document.getElementById("touchSkill1Name"),
        skill1Mask: document.getElementById("touchSkill1Mask"),
        skill2Name: document.getElementById("touchSkill2Name"),
        skill2Mask: document.getElementById("touchSkill2Mask"),
        ultName: document.getElementById("touchUltName"),
        ultMask: document.getElementById("touchUltMask"),
        subMask: document.getElementById("touchSubMask"),
        scrollName: document.getElementById("touchScrollName"),
        scrollMask: document.getElementById("touchScrollMask"),
        summonName: document.getElementById("touchSummonName"),
        summonMask: document.getElementById("touchSummonMask"),
        summonCharges: document.getElementById("touchSummonCharges"),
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
      this.justPressedSub = false;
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
      this._bindActionBtn(this.dom.btnSub, "sub");
      this._bindActionBtn(this.dom.btnScroll, "scroll");
      this._bindActionBtn(this.dom.btnSummon, "summon");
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
        if (action === "sub") {
          this.justPressedSub = true;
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

      // 移动端按住普攻键可平滑连打 4 段普攻（火影手游手感）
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
      this.justPressedSub = false;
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
          sub: false,
          scroll: false,
          summon: false,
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
        sub: this.justPressedSub,
        scroll: this.bufferTimers.scroll > 0,
        summon: this.bufferTimers.summon > 0,
        consume: (action) => {
          if (action in this.bufferTimers) {
            this.bufferTimers[action] = 0;
          }
        },
      };
    }

    /**
     * 将当前控制角色的技能名称、冷却、满豆与可替身状态同步到移动端按键
     */
    syncHud(fighter) {
      if (!this.enabled || !fighter) return;
      this.dom.skill1Name.textContent = fighter.config.skill1.shortName;
      this.dom.skill2Name.textContent = fighter.config.skill2.shortName;
      this.dom.ultName.textContent = fighter.config.ultimate.shortName;
      if (this.dom.scrollName && fighter.scrollSpec) {
        this.dom.scrollName.textContent = fighter.scrollSpec.shortName;
      }
      if (this.dom.summonName) {
        const nextSm = fighter.getNextSummonSpec ? fighter.getNextSummonSpec() : fighter.summonSpec;
        this.dom.summonName.textContent = nextSm ? nextSm.shortName : "已用完";
      }

      const subCost = (NinjaGame.CONFIG && NinjaGame.CONFIG.combat.subChakraCost) || 1;
      this._setMask(this.dom.skill1Mask, fighter.skill1Cd);
      this._setMask(this.dom.skill2Mask, fighter.skill2Cd);
      if (fighter.subCd > 0.05) {
        this._setMask(this.dom.subMask, fighter.subCd);
      } else if (fighter.chakra < subCost) {
        this.dom.subMask.textContent = "缺豆";
        this.dom.subMask.classList.add("visible");
      } else {
        this.dom.subMask.classList.remove("visible");
      }
      this._setMask(this.dom.scrollMask, fighter.scrollCd);
      this._setMask(this.dom.summonMask, fighter.summonCd);

      if (this.dom.summonCharges) {
        this.dom.summonCharges.textContent = `×${fighter.summonCharges}`;
      }
      if (this.dom.btnSummon) {
        this.dom.btnSummon.classList.toggle("empty", fighter.summonCharges <= 0);
      }

      const ultReady = fighter.chakra >= fighter.config.ultimate.chakraCost;
      this.dom.btnUlt.classList.toggle("ready", ultReady);
      if (!ultReady) {
        this.dom.ultMask.textContent = `${fighter.chakra}/${fighter.config.ultimate.chakraCost}`;
        this.dom.ultMask.classList.add("visible");
      } else {
        this.dom.ultMask.classList.remove("visible");
      }

      this.dom.btnSub.classList.toggle("urgent", fighter.canSubstitute());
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

  NinjaGame.TouchController = TouchController;
})(window);

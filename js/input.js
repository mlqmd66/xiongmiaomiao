(function (global) {
  const StreetArena = (global.StreetArena = global.StreetArena || {});

  /**
   * 键盘输入管理器
   * 支持：持续按住检测、单帧按下检测、输入缓冲（格斗游戏手感关键）
   */
  class InputManager {
    constructor() {
      this.downCodes = new Set();
      this.justPressedCodes = new Set();
      this.bufferTimers = new Map(); // keyCode -> 剩余缓冲秒数
      this.bufferWindow = 0.14;

      this._onKeyDown = this._onKeyDown.bind(this);
      this._onKeyUp = this._onKeyUp.bind(this);
      this._onBlur = this._onBlur.bind(this);

      window.addEventListener("keydown", this._onKeyDown);
      window.addEventListener("keyup", this._onKeyUp);
      window.addEventListener("blur", this._onBlur);
    }

    _onKeyDown(e) {
      const preventCodes = [
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "Space",
      ];
      if (preventCodes.includes(e.code)) {
        e.preventDefault();
      }
      if (!this.downCodes.has(e.code)) {
        this.justPressedCodes.add(e.code);
        this.bufferTimers.set(e.code, this.bufferWindow);
      }
      this.downCodes.add(e.code);
    }

    _onKeyUp(e) {
      this.downCodes.delete(e.code);
    }

    _onBlur() {
      this.downCodes.clear();
      this.justPressedCodes.clear();
      this.bufferTimers.clear();
    }

    update(dt) {
      for (const [code, remain] of this.bufferTimers.entries()) {
        const next = remain - dt;
        if (next <= 0) {
          this.bufferTimers.delete(code);
        } else {
          this.bufferTimers.set(code, next);
        }
      }
    }

    endFrame() {
      this.justPressedCodes.clear();
    }

    isDown(codes) {
      for (let i = 0; i < codes.length; i++) {
        if (this.downCodes.has(codes[i])) return true;
      }
      return false;
    }

    wasPressed(codes) {
      for (let i = 0; i < codes.length; i++) {
        if (this.justPressedCodes.has(codes[i])) return true;
      }
      return false;
    }

    hasBuffered(codes) {
      for (let i = 0; i < codes.length; i++) {
        if ((this.bufferTimers.get(codes[i]) || 0) > 0) return true;
      }
      return false;
    }

    consumeBuffered(codes) {
      for (let i = 0; i < codes.length; i++) {
        this.bufferTimers.delete(codes[i]);
      }
    }

    /**
     * 将按键表转换为统一的动作指令对象（方便玩家与 AI 共用同一套控制接口）
     */
    getPlayerCommands(playerKeyMap) {
      let moveX = 0;
      let moveY = 0;
      if (this.isDown(playerKeyMap.left)) moveX -= 1;
      if (this.isDown(playerKeyMap.right)) moveX += 1;
      if (this.isDown(playerKeyMap.up)) moveY -= 1;
      if (this.isDown(playerKeyMap.down)) moveY += 1;

      return {
        moveX,
        moveY,
        attack: this.hasBuffered(playerKeyMap.attack),
        skill1: this.hasBuffered(playerKeyMap.skill1),
        skill2: this.hasBuffered(playerKeyMap.skill2),
        ultimate: this.hasBuffered(playerKeyMap.ultimate),
        escape: this.wasPressed(playerKeyMap.escape),
        item: this.hasBuffered(playerKeyMap.item || []),
        pet: this.hasBuffered(playerKeyMap.pet || []),
        consume: (action) => {
          if (playerKeyMap[action]) {
            this.consumeBuffered(playerKeyMap[action]);
          }
        },
      };
    }
  }

  StreetArena.InputManager = InputManager;
})(window);

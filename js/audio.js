(function (global) {
  const StreetArena = (global.StreetArena = global.StreetArena || {});

  /**
   * 零依赖主机级 Web Audio 音效引擎
   * 特色：
   *  - 所有悬停、点击、切换、打击音效均带有轻微随机音高/滤波抖动（±5%~8%），彻底消除机械重复感
   *  - 模拟主机机械按键的「阻尼按压 + 清脆触点」双层声学质感
   */
  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.masterGain = null;
      this.lastHoverAt = 0;
      this._unlocked = false;

      const unlock = () => this.unlock();
      window.addEventListener("pointerdown", unlock, { passive: true });
      window.addEventListener("keydown", unlock, { passive: true });
    }

    unlock() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.65;
        this.masterGain.connect(this.ctx.destination);
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      this._unlocked = true;
    }

    setEnabled(flag) {
      this.enabled = !!flag;
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.enabled ? 0.65 : 0, this.ctx.currentTime, 0.02);
      }
    }

    _ready() {
      if (!this.enabled) return false;
      if (!this.ctx) this.unlock();
      return !!(this.ctx && this.masterGain && this.ctx.state === "running");
    }

    _rand(min, max) {
      return min + Math.random() * (max - min);
    }

    /**
     * 悬停 / 焦点移动音效（极短清脆木竹/金属拨片声 + 随机微调音高）
     */
    playHover() {
      const nowMs = performance.now();
      if (nowMs - this.lastHoverAt < 45) return;
      this.lastHoverAt = nowMs;
      if (!this._ready()) return;

      const t = this.ctx.currentTime;
      const baseFreq = 640 * this._rand(0.93, 1.09);

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();

      osc.type = "triangle";
      osc.frequency.setValueAtTime(baseFreq, t);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.38, t + 0.038);

      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1450 * this._rand(0.9, 1.12), t);
      filter.Q.value = 2.4;

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.048);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.055);
    }

    /**
     * 主机机械开关点击确认音效（低频阻尼厚实触底 + 高频轻清金属回弹 + 随机音高）
     */
    playClick(heavy = false) {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;
      const pitch = this._rand(0.94, 1.06);

      // 1. 低频机械按压阻尼 Thump
      const subOsc = this.ctx.createOscillator();
      const subGain = this.ctx.createGain();
      subOsc.type = "sine";
      subOsc.frequency.setValueAtTime((heavy ? 185 : 220) * pitch, t);
      subOsc.frequency.exponentialRampToValueAtTime(58 * pitch, t + 0.075);

      subGain.gain.setValueAtTime(0.0001, t);
      subGain.gain.linearRampToValueAtTime(heavy ? 0.28 : 0.2, t + 0.005);
      subGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);

      subOsc.connect(subGain);
      subGain.connect(this.masterGain);
      subOsc.start(t);
      subOsc.stop(t + 0.095);

      // 2. 高频清脆开关回弹 Click
      const hiOsc = this.ctx.createOscillator();
      const hiGain = this.ctx.createGain();
      hiOsc.type = "triangle";
      hiOsc.frequency.setValueAtTime((heavy ? 980 : 1120) * pitch, t + 0.006);
      hiOsc.frequency.exponentialRampToValueAtTime(520 * pitch, t + 0.06);

      hiGain.gain.setValueAtTime(0.0001, t + 0.006);
      hiGain.gain.linearRampToValueAtTime(heavy ? 0.16 : 0.12, t + 0.011);
      hiGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);

      hiOsc.connect(hiGain);
      hiGain.connect(this.masterGain);
      hiOsc.start(t + 0.006);
      hiOsc.stop(t + 0.08);
    }

    /**
     * 返回 / 取消音效（柔和低沉回退音）
     */
    playBack() {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;
      const pitch = this._rand(0.95, 1.05);

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(420 * pitch, t);
      osc.frequency.exponentialRampToValueAtTime(195 * pitch, t + 0.085);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.16, t + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.095);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.1);
    }

    /**
     * 切换斗士 / 页签音效（利落轻滑声）
     */
    playSwitch() {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;
      const pitch = this._rand(0.92, 1.08);

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(340 * pitch, t);
      osc.frequency.exponentialRampToValueAtTime(860 * pitch, t + 0.055);

      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(1900 * pitch, t);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.08);
    }

    /**
     * 开局 3-2-1 / FIGHT! 太鼓提示音
     */
    playCountdown(isFight = false) {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = isFight ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(isFight ? 520 : 330, t);
      osc.frequency.exponentialRampToValueAtTime(isFight ? 140 : 120, t + (isFight ? 0.28 : 0.14));

      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(isFight ? 2400 : 1100, t);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(isFight ? 0.26 : 0.18, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + (isFight ? 0.34 : 0.17));

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + (isFight ? 0.36 : 0.18));
    }

    /**
     * 战斗命中打击音效（支持 0=清脆轻击 / 1=扎实中击 / 2=低频重锤 三档顿挫递增）
     */
    playHit(level = 0) {
      if (!this._ready()) return;
      const tier = typeof level === "number" ? level : level ? 2 : 0;
      const t = this.ctx.currentTime;
      const pitch = this._rand(0.9, 1.11);

      const startFreq = tier >= 2 ? 165 : tier === 1 ? 215 : 275;
      const endFreq = tier >= 2 ? 36 : tier === 1 ? 48 : 66;
      const bodyDur = tier >= 2 ? 0.17 : tier === 1 ? 0.12 : 0.085;
      const bodyGain = tier >= 2 ? 0.34 : tier === 1 ? 0.24 : 0.17;

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = tier >= 2 ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(startFreq * pitch, t);
      osc.frequency.exponentialRampToValueAtTime(endFreq * pitch, t + bodyDur * 0.85);

      const lpf = this.ctx.createBiquadFilter();
      lpf.type = "lowpass";
      lpf.frequency.value = tier >= 2 ? 520 : tier === 1 ? 760 : 1200;

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(bodyGain, t + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + bodyDur);

      osc.connect(lpf);
      lpf.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + bodyDur + 0.01);

      // 噪声脆击感（逐档加厚，重击更厚实炸裂）
      const nDur = tier >= 2 ? 0.095 : tier === 1 ? 0.062 : 0.04;
      const bufSize = Math.floor(this.ctx.sampleRate * nDur);
      const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / bufSize);
      }
      const noise = this.ctx.createBufferSource();
      noise.buffer = buf;

      const nf = this.ctx.createBiquadFilter();
      nf.type = "bandpass";
      nf.frequency.value = (tier >= 2 ? 980 : tier === 1 ? 1450 : 2050) * pitch;

      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(tier >= 2 ? 0.22 : tier === 1 ? 0.15 : 0.1, t);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + nDur);

      noise.connect(nf);
      nf.connect(ng);
      ng.connect(this.masterGain);
      noise.start(t);
    }

    /**
     * 挥拳 / 挥棒破风音效（支持 0=轻快 / 1=中重 / 2=蓄力重挥三档）
     */
    playSwing(level = 0) {
      if (!this._ready()) return;
      const tier = typeof level === "number" ? level : level ? 2 : 0;
      const t = this.ctx.currentTime;
      const pitch = this._rand(0.9, 1.12);
      const dur = tier >= 2 ? 0.14 : tier === 1 ? 0.1 : 0.07;
      const bufSize = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        const env = Math.sin((i / bufSize) * Math.PI);
        data[i] = (Math.random() * 2 - 1) * env;
      }
      const noise = this.ctx.createBufferSource();
      noise.buffer = buf;

      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime((tier >= 2 ? 860 : tier === 1 ? 1280 : 1780) * pitch, t);
      filter.frequency.exponentialRampToValueAtTime((tier >= 2 ? 280 : tier === 1 ? 460 : 720) * pitch, t + dur);
      filter.Q.value = tier >= 2 ? 1.9 : 1.5;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(tier >= 2 ? 0.19 : tier === 1 ? 0.13 : 0.095, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      noise.start(t);
    }

    /**
     * 技能前摇起手蓄力音效（利落霓虹充能切音）
     */
    playSkillCast() {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;
      const pitch = this._rand(0.92, 1.09);

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(280 * pitch, t);
      osc.frequency.exponentialRampToValueAtTime(760 * pitch, t + 0.085);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.12);
    }

    /**
     * 脱身烟雾 / 终极大招爆发音效
     */
    playPoof() {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;
      const bufSize = Math.floor(this.ctx.sampleRate * 0.16);
      const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 1.6);
      }
      const noise = this.ctx.createBufferSource();
      noise.buffer = buf;

      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(1400 * this._rand(0.9, 1.12), t);
      filter.frequency.exponentialRampToValueAtTime(240, t + 0.16);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      noise.start(t);
    }

    playUltimateBoom() {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(140, t);
      osc.frequency.exponentialRampToValueAtTime(34, t + 0.45);

      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(900, t);
      filter.frequency.exponentialRampToValueAtTime(120, t + 0.45);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.32, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.5);
    }

    /**
     * 自动给全站交互按钮/卡片绑定悬停与点击随机音效
     */
    bindGlobalUiSounds() {
      const selector = "button, .cover-btn, .prep-tab, .cs-tab, .cs-roster-item, .lo-option-card, .lo-order-slot, .cs-loadout-pill, .btn-tool, .btn-overlay, select";

      document.addEventListener("pointerenter", (e) => {
        const target = e.target && e.target.closest ? e.target.closest(selector) : null;
        if (!target || target.classList.contains("touch-btn")) return;
        this.playHover();
      }, true);

      document.addEventListener("pointerdown", (e) => {
        const target = e.target && e.target.closest ? e.target.closest(selector) : null;
        if (!target || target.classList.contains("touch-btn")) return;
        this.unlock();
        if (target.id === "btnCsBack" || target.id === "btnBackToCover" || target.id === "btnOverlayCover" || target.id === "btnCloseOnline" || target.id === "btnCloseSettings" || target.id === "btnCancelRoom") {
          this.playBack();
        } else if (target.classList.contains("prep-tab") || target.classList.contains("cs-tab") || target.classList.contains("cs-roster-item") || target.classList.contains("lo-option-card")) {
          this.playSwitch();
        } else {
          const isPrimary = target.classList.contains("primary") || target.classList.contains("online");
          this.playClick(isPrimary);
        }
      }, true);
    }
  }

  StreetArena.AudioEngine = AudioEngine;
})(window);

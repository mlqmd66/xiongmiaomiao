(function (global) {
  const StreetArena = (global.StreetArena = global.StreetArena || {});

  /**
   * 2.5D Canvas 渲染器
   * 核心原则：
   *  - 地面阴影渲染在 (x, y)
   *  - 实体身体渲染在 (x, y - z)
   *  - 所有斗士、飞行道具、脱身警示桶严格按 Y 坐标从小到大排序渲染（实现前后纵深遮挡）
   */
  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.width = canvas.width;
      this.height = canvas.height;
      this.envTime = 0;

      // 实时飘动的黄昏尘埃与街灯暖光微粒（全分辨率锐利渲染，绝不降分辨率糊屏）
      this.ambientMotes = [];
      for (let i = 0; i < 24; i++) {
        this.ambientMotes.push({
          x: Math.random() * 1200,
          y: Math.random() * 620,
          vx: (Math.random() - 0.5) * 20,
          vy: -(8 + Math.random() * 18),
          size: 3 + (i % 2) * 2,
          phase: Math.random() * Math.PI * 2,
          warm: i % 4 !== 0,
        });
      }

      // 角色像素序列帧图集缓存（支持高清邻近采样渲染、受击闪白与同款残影分身）
      this.spriteSheets = {};
      this._tintCanvas = document.createElement("canvas");
      this._tintCanvas.width = 64;
      this._tintCanvas.height = 64;
      this._tintCtx = this._tintCanvas.getContext("2d");
      this._loadSpriteSheet("wind_blade", {
        src: "assets/sprite_wind_blade.png?v=20261215",
        cellW: 64,
        cellH: 64,
        cols: 4,
        rows: 7,
        centerX: 29,
        footY: 58,
        drawScale: 2.05,
      });
      // 苍岚高清 16 帧受击/浮空/倒地/扶棍起身专属序列帧
      this._loadSpriteSheet("wind_blade_hurt", {
        src: "assets/sprite_wind_blade_hurt.png?v=20261215",
        cellW: 256,
        cellH: 192,
        cols: 4,
        rows: 4,
        centerX: 128,
        footY: 176,
        drawScale: 0.74,
      });
      // 苍岚高清 24 帧（6x4）普攻 5A 连段与疾风突斩专属序列帧
      this._loadSpriteSheet("wind_blade_atk", {
        src: "assets/sprite_wind_blade_atk.png?v=20261215",
        cellW: 224,
        cellH: 192,
        cols: 6,
        rows: 4,
        centerX: 112,
        footY: 176,
        drawScale: 0.67,
      });
      // 苍岚全套高清像素动作图集（待机 / 奔跑 / 一技能疾风步与突斩 / 二技能普通与强化 / 大招三连飓风 / 独立青色旋风）
      this._loadSpriteSheet("wind_blade_idle", {
        src: "assets/sprite_wind_blade_idle.png?v=20261215",
        cellW: 192,
        cellH: 192,
        cols: 6,
        rows: 1,
        centerX: 96,
        footY: 176,
        drawScale: 0.67,
      });
      this._loadSpriteSheet("wind_blade_run", {
        src: "assets/sprite_wind_blade_run.png?v=20261215",
        cellW: 192,
        cellH: 192,
        cols: 6,
        rows: 1,
        centerX: 96,
        footY: 176,
        drawScale: 0.71,
      });
      this._loadSpriteSheet("wind_blade_skill1", {
        src: "assets/sprite_wind_blade_skill1.png?v=20261215",
        cellW: 240,
        cellH: 192,
        cols: 6,
        rows: 2,
        centerX: 120,
        footY: 176,
        drawScale: 0.85,
      });
      this._loadSpriteSheet("wind_blade_skill2", {
        src: "assets/sprite_wind_blade_skill2.png?v=20261215",
        cellW: 288,
        cellH: 256,
        cols: 4,
        rows: 3,
        centerX: 116,
        footY: 238,
        drawScale: 0.49,
      });
      this._loadSpriteSheet("wind_blade_skill2_enh", {
        src: "assets/sprite_wind_blade_skill2_enh.png?v=20261215",
        cellW: 208,
        cellH: 208,
        cols: 6,
        rows: 2,
        centerX: 104,
        footY: 190,
        drawScale: 0.78,
      });
      this._loadSpriteSheet("wind_blade_ult", {
        src: "assets/sprite_wind_blade_ult.png?v=20261215",
        cellW: 224,
        cellH: 208,
        cols: 6,
        rows: 4,
        centerX: 112,
        footY: 192,
        drawScale: 0.76,
      });
      this._loadSpriteSheet("wind_blade_tornado_blue", {
        src: "assets/sprite_wind_blade_tornado_blue.png?v=20261215",
        cellW: 160,
        cellH: 240,
        cols: 4,
        rows: 1,
        centerX: 80,
        footY: 226,
        drawScale: 0.65,
      });
    }

    _loadSpriteSheet(charId, spec) {
      const entry = Object.assign({ img: null, loaded: false }, spec);
      const img = new Image();
      img.onload = () => {
        entry.loaded = true;
      };
      img.onerror = () => {
        entry.loaded = false;
      };
      img.src = spec.src;
      entry.img = img;
      this.spriteSheets[charId] = entry;
    }

    /**
     * 将角色当前战斗状态、连段与帧进度精准映射到 4x7 序列帧 (row, col)
     * Row 0: 待机(4) | Row 1: 奔跑(4) | Row 2: 常规挥棒攻击(4) | Row 3: 4A铲踢/5A旋砸/疾风突斩(4)
     * Row 4: 疾风步/气旋蓄力/气旋释放/大招压阵(4) | Row 5: 轻重受击/浮空升落(4) | Row 6: 砸地弹起/倒地/撑起/起身(4)
     */
    _resolveSpriteFrame(fighter) {
      const st = fighter.state;
      const t = fighter.stateTimer || 0;
      const dur = Math.max(0.05, fighter.stateDuration || 0.35);
      const prog = Math.min(1, Math.max(0, t / dur));

      if (st === "dead") return { row: 6, col: 1 };
      if (st === "knockdown") return { row: 6, col: t < 0.14 ? 0 : 1 };
      if (st === "wakeup") return { row: 6, col: t < 0.13 ? 2 : 3 };
      if (st === "airborne") return { row: 5, col: fighter.vz > 40 ? 2 : 3 };
      if (st === "hitstun") return { row: 5, col: t < 0.12 ? 0 : 1 };
      if (st === "idle") return { row: 0, col: Math.floor(fighter.animTime * 6.5) % 4 };
      if (st === "move") return { row: 1, col: Math.floor(fighter.animTime * 12) % 4 };

      if (st === "attack") {
        const step =
          fighter.activeBackSlash ||
          fighter.activeFollowUpAttack ||
          (fighter.config.normalCombo && fighter.config.normalCombo[fighter.comboStep]);
        if (!step) return { row: 2, col: 1 };
        const inWindup = t < step.startup;
        const inActive = t <= step.activeEnd;

        // 疾风突斩（一技能派生普攻）
        if (fighter.activeFollowUpAttack) {
          if (inWindup) return { row: 2, col: 0 };
          if (inActive) return { row: 3, col: 3 };
          return { row: 2, col: 3 };
        }
        // 4A 滑步穿身铲
        if (step.animPose === "slide") {
          if (inWindup) return { row: 4, col: 0 };
          if (inActive) return { row: 3, col: 0 };
          return { row: 2, col: 3 };
        }
        // 5A 360° 回身旋棍砸
        if (step.animPose === "spinFinish") {
          if (inWindup) return { row: 3, col: 1 };
          if (inActive) return { row: 3, col: 2 };
          return { row: 2, col: 3 };
        }
        // 2A 斜上挑
        if (step.animPose === "uppercut") {
          if (inWindup) return { row: 2, col: 0 };
          if (inActive) return { row: 2, col: 2 };
          return { row: 2, col: 3 };
        }
        // 1A / 3A 快直挥与连抽
        if (inWindup) return { row: 2, col: 0 };
        if (inActive) return { row: 2, col: 1 };
        return { row: 2, col: 3 };
      }

      if (st === "skill1") {
        return { row: 4, col: 0 };
      }
      if (st === "skill2") {
        const spec = fighter.config.skill2 || {};
        const fireTime = fighter.skill2Enhanced && spec.enhancedFireTime ? spec.enhancedFireTime : (spec.fireTime || 0.08);
        return { row: 4, col: t < fireTime ? 1 : 2 };
      }
      if (st === "ultimate") {
        return prog > 0.78 ? { row: 2, col: 2 } : { row: 4, col: 3 };
      }
      if (st === "item" || st === "pet") {
        return { row: 4, col: 2 };
      }
      return { row: 0, col: 0 };
    }

    /**
     * 使用离屏缓冲把单帧像素精灵染成纯色剪影（受击闪白 / 残影分身）
     */
    _getTintedSpriteCanvas(sheet, row, col, color) {
      const tc = this._tintCanvas;
      const tctx = this._tintCtx;
      if (!tc || !tctx) return null;
      if (tc.width !== sheet.cellW || tc.height !== sheet.cellH) {
        tc.width = sheet.cellW;
        tc.height = sheet.cellH;
      }
      tctx.clearRect(0, 0, tc.width, tc.height);
      tctx.globalCompositeOperation = "source-over";
      tctx.imageSmoothingEnabled = false;
      tctx.drawImage(
        sheet.img,
        col * sheet.cellW,
        row * sheet.cellH,
        sheet.cellW,
        sheet.cellH,
        0,
        0,
        sheet.cellW,
        sheet.cellH
      );
      tctx.globalCompositeOperation = "source-in";
      tctx.fillStyle = color;
      tctx.fillRect(0, 0, tc.width, tc.height);
      tctx.globalCompositeOperation = "source-over";
      return tc;
    }

    /**
     * 苍岚专属 16 帧（4x4）受击/浮空/砸地倒地/扶棍起身帧映射
     */
    _resolveHurtSpriteFrame(fighter) {
      const st = fighter.state;
      const t = fighter.stateTimer || 0;
      const dur = Math.max(0.05, fighter.stateDuration || 0.35);
      const prog = Math.min(1, Math.max(0, t / dur));

      if (st === "hitstun") {
        // 重击起手瞬间展示爆裂火花重受击帧，随后按硬直进度流畅演进：轻击退 -> 踉跄 -> 稳步
        if (fighter.hitFlashTimer > 0.05 && (dur >= 0.44 || fighter.comboDamageTaken >= 55)) {
          return { row: 1, col: 0 };
        }
        if (prog < 0.25) return { row: 0, col: 0 };
        if (prog < 0.52) return { row: 0, col: 1 };
        if (prog < 0.8) return { row: 0, col: 2 };
        return { row: 0, col: 3 };
      }
      if (st === "airborne") {
        if (fighter.vz > 140) return { row: 1, col: 1 };
        if (fighter.vz >= -120) return { row: 1, col: 2 };
        return { row: 1, col: 3 };
      }
      if (st === "knockdown") {
        if (t < 0.13) return { row: 2, col: 0 };
        if (t < 0.27) return { row: 2, col: 1 };
        if (t < 0.44) return { row: 2, col: 2 };
        return { row: 2, col: 3 };
      }
      if (st === "dead") {
        if (fighter.z > 4) {
          if (fighter.vz > 140) return { row: 1, col: 1 };
          if (fighter.vz >= -120) return { row: 1, col: 2 };
          return { row: 1, col: 3 };
        }
        if (t < 0.15) return { row: 2, col: 0 };
        if (t < 0.3) return { row: 2, col: 1 };
        return { row: 2, col: 2 };
      }
      if (st === "wakeup") {
        if (prog < 0.25) return { row: 3, col: 0 };
        if (prog < 0.52) return { row: 3, col: 1 };
        if (prog < 0.78) return { row: 3, col: 2 };
        return { row: 3, col: 3 };
      }
      return null;
    }

    /**
     * 苍岚专属 24 帧（6x4）普攻 5A 连段与疾风突斩帧映射
     * Row 0: 1A 快直挥 (蓄力引拍 -> 青金下劈 -> 命中爆发 -> 收势)
     * Row 1: 2A 疾风反抽 (横拉蓄力 -> 270°大横扫 -> 全展抽击 -> 旋身下蹲)
     * Row 2: 4A 滑步穿身铲 (伏身 -> 扬尘滑入 -> 疾风突刺铲 -> 滑刹起跳蓄力)
     * Row 3: 5A 回身旋棍砸 (腾空举棍 -> 下砸蓄力 -> 爆裂砸地火花 -> 余震起棍归位)
     */
    _resolveAtkSpriteFrame(fighter) {
      if (fighter.state !== "attack") return null;
      const step =
        fighter.activeBackSlash ||
        fighter.activeFollowUpAttack ||
        (fighter.config.normalCombo && fighter.config.normalCombo[fighter.comboStep]);
      if (!step) return { row: 0, col: 2 };

      const t = fighter.stateTimer || 0;
      const startup = Math.max(0.02, step.startup || 0.08);
      const activeEnd = Math.max(startup + 0.02, step.activeEnd || 0.16);
      const dur = Math.max(activeEnd + 0.02, step.duration || fighter.stateDuration || 0.3);

      const inWindup = t < startup;
      const inActive = !inWindup && t <= activeEnd;
      const wp = inWindup ? t / startup : 1;
      const ap = inActive ? (t - startup) / (activeEnd - startup) : 1;
      const rp = !inWindup && !inActive ? Math.min(1, (t - activeEnd) / Math.max(0.02, dur - activeEnd)) : 0;

      // 疾风突斩（一技能派生突进斩）
      if (fighter.activeFollowUpAttack) {
        if (inWindup) return { row: 1, col: wp < 0.5 ? 0 : 1 };
        if (inActive) return { row: 1, col: ap < 0.5 ? 2 : 3 };
        return rp < 0.55 ? { row: 1, col: 4 } : { row: 0, col: 5 };
      }

      // 4A 滑步穿身铲 -> Row 2 完整 6 帧
      if (step.animPose === "slide" || fighter.comboStep === 3) {
        if (inWindup) return { row: 2, col: wp < 0.45 ? 0 : 1 };
        if (inActive) return { row: 2, col: ap < 0.5 ? 2 : 3 };
        return { row: 2, col: rp < 0.5 ? 4 : 5 };
      }

      // 5A 回身旋棍砸 -> Row 3 完整 6 帧
      if (step.animPose === "spinFinish" || fighter.comboStep === 4) {
        if (inWindup) return { row: 3, col: wp < 0.55 ? 0 : 1 };
        if (inActive) return { row: 3, col: ap < 0.55 ? 2 : 3 };
        return { row: 3, col: rp < 0.52 ? 4 : 5 };
      }

      // 3A 蓄力重挑 -> 蓄力高举 -> 青金重劈扫挑 -> 伏身衔接 4A 滑铲
      if (step.animPose === "uppercut" || fighter.comboStep === 2) {
        if (inWindup) return wp < 0.5 ? { row: 1, col: 1 } : { row: 2, col: 5 };
        if (inActive) return ap < 0.5 ? { row: 0, col: 2 } : { row: 1, col: 2 };
        return { row: 1, col: rp < 0.55 ? 4 : 5 };
      }

      // 2A 疾风反抽 -> Row 1 完整 6 帧
      if (step.animPose === "kick" || fighter.comboStep === 1) {
        if (inWindup) return { row: 1, col: wp < 0.45 ? 0 : 1 };
        if (inActive) return { row: 1, col: ap < 0.52 ? 2 : 3 };
        return { row: 1, col: rp < 0.55 ? 4 : 5 };
      }

      // 1A 快直挥 -> Row 0 完整 6 帧
      if (inWindup) return { row: 0, col: wp < 0.48 ? 0 : 1 };
      if (inActive) return { row: 0, col: ap < 0.52 ? 2 : 3 };
      return { row: 0, col: rp < 0.52 ? 4 : 5 };
    }

    /**
     * 苍岚全套高清专属序列帧路由（按战斗状态无缝切换待机/奔跑/普攻/一二技能/大招/受击图集）
     */
    _resolveHdSprite(fighter) {
      const id = fighter.config.id;
      const st = fighter.state;
      const t = fighter.stateTimer || 0;
      const dur = Math.max(0.05, fighter.stateDuration || 0.35);
      const prog = Math.min(1, Math.max(0, t / dur));

      // 1. 受击 / 浮空 / 倒地 / 死亡 / 起身 -> 16 帧受击图集
      const hurtSheet = this.spriteSheets[`${id}_hurt`];
      if (hurtSheet && hurtSheet.loaded) {
        const hf = this._resolveHurtSpriteFrame(fighter);
        if (hf) return { sheet: hurtSheet, frame: hf, isHdAction: true };
      }

      // 2. 待机 6 帧呼吸循环
      if (st === "idle") {
        const idleSheet = this.spriteSheets[`${id}_idle`];
        if (idleSheet && idleSheet.loaded) {
          return { sheet: idleSheet, frame: { row: 0, col: Math.floor((fighter.animTime || 0) * 8) % 6 }, isHdAction: true };
        }
      }

      // 3. 奔跑 6 帧冲刺循环
      if (st === "move") {
        const runSheet = this.spriteSheets[`${id}_run`];
        if (runSheet && runSheet.loaded) {
          return { sheet: runSheet, frame: { row: 0, col: Math.floor((fighter.animTime || 0) * 13) % 6 }, isHdAction: true };
        }
      }

      // 4. 一技能「疾风步」6 帧（Row 0）
      if (st === "skill1") {
        const s1Sheet = this.spriteSheets[`${id}_skill1`];
        if (s1Sheet && s1Sheet.loaded) {
          let col = 5;
          if (prog < 0.14) col = 0;
          else if (prog < 0.34) col = 1;
          else if (prog < 0.56) col = 2;
          else if (prog < 0.74) col = 3;
          else if (prog < 0.9) col = 4;
          return { sheet: s1Sheet, frame: { row: 0, col }, isHdAction: true };
        }
      }

      // 5. 普攻：一技能派生「疾风突斩」优先使用 skill1 Row 1 的 6 帧半月突斩；常规 1A~5A 使用 24 帧普攻图集
      if (st === "attack") {
        if (fighter.activeFollowUpAttack) {
          const s1Sheet = this.spriteSheets[`${id}_skill1`];
          if (s1Sheet && s1Sheet.loaded) {
            let col = 5;
            if (t < 0.035) col = 0;
            else if (t < 0.075) col = 1;
            else if (t < 0.12) col = 2;
            else if (t < 0.225) col = 3;
            else if (t < 0.30) col = 4;
            return { sheet: s1Sheet, frame: { row: 1, col }, isHdAction: true };
          }
        }
        const atkSheet = this.spriteSheets[`${id}_atk`];
        if (atkSheet && atkSheet.loaded) {
          const af = this._resolveAtkSpriteFrame(fighter);
          if (af) return { sheet: atkSheet, frame: af, isHdAction: true };
        }
      }

      // 6. 二技能「霓虹气旋」/ 联动强化「极速气旋」
      if (st === "skill2") {
        if (fighter.skill2Enhanced) {
          const s2eSheet = this.spriteSheets[`${id}_skill2_enh`];
          if (s2eSheet && s2eSheet.loaded) {
            let frame = { row: 1, col: 5 };
            if (t < 0.035) frame = { row: 0, col: 0 };
            else if (t < 0.068) frame = { row: 0, col: 1 };
            else if (t < 0.095) frame = { row: 0, col: 2 };
            else if (t < 0.17) frame = { row: 0, col: 3 };
            else if (t < 0.22) frame = { row: 1, col: 3 };
            else if (t < 0.26) frame = { row: 1, col: 4 };
            return { sheet: s2eSheet, frame, isHdAction: true };
          }
        }
        const s2Sheet = this.spriteSheets[`${id}_skill2`];
        if (s2Sheet && s2Sheet.loaded) {
          // 仅播放纯人物蓄力/挥棒/推波/收势帧（精准对齐 0.13s 出波瞬间的推棒顿帧）
          let frame = { row: 2, col: 3 };
          if (t < 0.035) frame = { row: 0, col: 1 };
          else if (t < 0.075) frame = { row: 0, col: 2 };
          else if (t < 0.115) frame = { row: 0, col: 3 };
          else if (t < 0.138) frame = { row: 1, col: 0 };
          else if (t < 0.255) frame = { row: 1, col: 1 };
          else if (t < 0.335) frame = { row: 2, col: 2 };
          return { sheet: s2Sheet, frame, isHdAction: true };
        }
      }

      // 7. 终极技「三连飓风破」：金炎起手 -> 向前三棍连击 -> 跃空后撤 -> 向前挥出巨型金青旋风 -> 扛棒收势
      if (st === "ultimate") {
        const ultSheet = this.spriteSheets[`${id}_ult`];
        if (ultSheet && ultSheet.loaded) {
          let frame = { row: 3, col: 5 };
          if (t < 0.12) frame = { row: 0, col: 0 };
          else if (t < 0.22) frame = { row: 0, col: 1 };
          else if (t < 0.31) frame = { row: 0, col: 2 };
          else if (t < 0.42) frame = { row: 0, col: 3 };
          else if (t < 0.48) frame = { row: 0, col: 4 };
          else if (t < 0.54) frame = { row: 0, col: 5 };
          else if (t < 0.64) frame = { row: 1, col: 0 };
          else if (t < 0.72) frame = { row: 1, col: 1 };
          else if (t < 0.84) frame = { row: 1, col: 2 };
          else if (t < 0.94) frame = { row: 1, col: 3 };
          else if (t < 1.0) frame = { row: 1, col: 4 };
          else if (t < 1.08) frame = { row: 1, col: 5 };
          else if (t < 1.15) frame = { row: 2, col: 0 };
          else if (t < 1.28) frame = { row: 2, col: 1 };
          else if (t < 1.38) frame = { row: 3, col: 2 };
          else if (t < 1.48) frame = { row: 3, col: 3 };
          else if (t < 1.56) frame = { row: 3, col: 4 };
          return { sheet: ultSheet, frame, isHdAction: true };
        }
      }

      // 8. 道具 / 宠物释放动作沿用高清推棒起势帧
      if (st === "item" || st === "pet") {
        const s2Sheet = this.spriteSheets[`${id}_skill2`];
        if (s2Sheet && s2Sheet.loaded) {
          return { sheet: s2Sheet, frame: prog < 0.4 ? { row: 0, col: 3 } : { row: 1, col: 1 }, isHdAction: true };
        }
      }

      return null;
    }

    /**
     * 一技能位移结束后的 1 秒强化阶段：在人物前后分层绘制与参考图同款的像素金青双旋涡气流
     * 主斜向粗金白光带 + 交织天青风带 + 外圈细拖尾风线 + 悬浮金青像素星点
     * layer = "back"（人物背后半圈） | "front"（人物胸腰/腿前半圈 + 像素星芒）
     */
    _drawWindSwirlAura(ctx, fighter, layer) {
      const t = fighter.animTime || 0;
      const rem = fighter.skill1EnhanceTimer || 0;
      const fade = Math.min(1, rem / 0.16);
      if (fade <= 0) return;

      const px = 2.5;
      const snap = (v) => Math.round(v / px) * px;
      const ribbons = [
        // 1. 脚踝/下摆金青小旋环（对应参考图腿侧内圈气流）
        {
          cy: -14, rx: 35, ry: 9, tilt: -0.15, speed: 8.6, phase: 1.1, span: Math.PI * 1.3,
          cEdge: "#d97706", cMain: "#facc15", cCore: "#fef9c3", hScale: 1.5, thinWisp: false,
        },
        // 2. 下层交织天青疾风带（紧贴金带下方缠绕外套下摆与双腿）
        {
          cy: -27, rx: 50, ry: 13, tilt: -0.2, speed: 9.8, phase: 3.5, span: Math.PI * 1.48,
          cEdge: "#0284c7", cMain: "#38bdf8", cCore: "#e0f2fe", hScale: 2.1, thinWisp: true,
        },
        // 3. 主视觉斜向粗金白大旋涡（对应参考图胸腰主金环）
        {
          cy: -43, rx: 55, ry: 15, tilt: -0.25, speed: 11.2, phase: 0.4, span: Math.PI * 1.62,
          cEdge: "#f59e0b", cMain: "#ffd43b", cCore: "#fffbe6", hScale: 2.9, thinWisp: true,
        },
        // 4. 上层辅青金细旋弧（肩颈外侧高速流线）
        {
          cy: -58, rx: 44, ry: 11, tilt: -0.22, speed: -9.4, phase: 2.2, span: Math.PI * 1.18,
          cEdge: "#0ea5e9", cMain: "#7dd3fc", cCore: "#fff9db", hScale: 1.4, thinWisp: false,
        },
      ];

      ctx.save();
      ctx.globalAlpha = (layer === "back" ? 0.84 : 0.98) * fade;

      for (let rIdx = 0; rIdx < ribbons.length; rIdx++) {
        const rb = ribbons[rIdx];
        const headAng = t * rb.speed + rb.phase;
        const steps = 42;
        const cosT = Math.cos(rb.tilt);
        const sinT = Math.sin(rb.tilt);
        const liftBob = Math.sin(t * 7.5 + rIdx * 1.9) * 2.5;

        for (let i = 0; i <= steps; i++) {
          const u = i / steps; // 0 = 尾端, 1 = 头部
          const ang = headAng - (1 - u) * rb.span * (rb.speed >= 0 ? 1 : -1);
          const s = Math.sin(ang);
          if (layer === "back" && s >= 0) continue;
          if (layer === "front" && s < 0) continue;

          // 头尾自然拉尖，中段饱满粗厚
          const taper = Math.pow(Math.sin(u * Math.PI), 0.78);
          if (taper < 0.14) continue;

          const lx = Math.cos(ang) * rb.rx;
          const ly = s * rb.ry;
          const wx = lx * cosT - ly * sinT;
          const wy = rb.cy + liftBob + lx * sinT + ly * cosT;

          const bx = snap(wx);
          const by = snap(wy);
          const bandH = Math.max(px, snap(px * rb.hScale * taper));
          const bandW = px * (taper > 0.55 ? 2.4 : 1.6);

          // 底部暖橙/深青外沿描边
          ctx.fillStyle = rb.cEdge;
          ctx.fillRect(bx, by + px * 0.5, bandW, bandH);
          // 主亮金/天青像素带
          ctx.fillStyle = rb.cMain;
          ctx.fillRect(bx, by, bandW, Math.max(px, bandH - px * 0.5));
          // 中央亮白高光流线
          if (taper > 0.42) {
            ctx.fillStyle = rb.cCore;
            ctx.fillRect(bx, by + Math.max(0, (bandH - px) * 0.25), bandW, px);
          }

          // 外圈伴随细风线（还原参考图金带外缘的平行细弧）
          if (rb.thinWisp && i % 2 === 0 && taper > 0.35 && taper < 0.9) {
            const wlx = Math.cos(ang) * (rb.rx + 7);
            const wly = s * (rb.ry + 3.5);
            const wwx = snap(wlx * cosT - wly * sinT);
            const wwy = snap(rb.cy + liftBob + wlx * sinT + wly * cosT);
            ctx.fillStyle = rb.cMain;
            ctx.fillRect(wwx, wwy, px * 1.4, px);
          }
        }
      }

      // 前景层悬浮散落的像素金青星点与小十字星芒（与参考图外围星点一致）
      if (layer === "front") {
        for (let k = 0; k < 8; k++) {
          const cycle = (t * 2.1 + k * 0.125) % 1;
          const ang = t * 5.6 + k * 0.85;
          const rad = 36 + (k % 3) * 12;
          const sx = snap(Math.cos(ang) * rad);
          const sy = snap(-10 - cycle * 74);
          const isGold = k % 3 !== 2;
          ctx.fillStyle = isGold ? "#fff9c4" : "#bae6fd";
          ctx.fillRect(sx, sy, px, px);
          if (cycle > 0.22 && cycle < 0.72 && k % 2 === 0) {
            ctx.fillStyle = isGold ? "#fbbf24" : "#38bdf8";
            ctx.fillRect(sx - px, sy, px, px);
            ctx.fillRect(sx + px, sy, px, px);
            ctx.fillRect(sx, sy - px, px, px);
            ctx.fillRect(sx, sy + px, px, px);
          }
        }
      }

      ctx.restore();
    }

    /**
     * 渲染基于像素序列帧图集的斗士本体（邻近采样零模糊 + 落地挤压 + 受击闪白）
     */
    _drawSpriteFighter(ctx, fighter, sheet) {
      let activeSheet = sheet;
      let frame = null;
      let usingAtkSheet = false;
      const resolved = this._resolveHdSprite(fighter);
      if (resolved) {
        activeSheet = resolved.sheet;
        frame = resolved.frame;
        usingAtkSheet = !!resolved.isHdAction;
      }
      if (!frame) {
        frame = this._resolveSpriteFrame(fighter);
      }
      sheet = activeSheet;
      let sx = sheet.drawScale || 2.05;
      let sy = sheet.drawScale || 2.05;
      let offsetX = 0;
      let offsetY = 0;
      let tilt = 0;

      if (fighter.landSquashTimer > 0) {
        const sq = fighter.landSquashTimer / 0.14;
        sx *= 1 + 0.14 * sq;
        sy *= 1 - 0.13 * sq;
      }

      // 仅对旧版少帧序列图叠加程序化形变；24帧精绘普攻图自带完整蓄力/刀光/跃砸动作，保持原帧锐利无畸变
      if (fighter.state === "attack" && !usingAtkSheet) {
        const step =
          fighter.activeBackSlash ||
          fighter.activeFollowUpAttack ||
          (fighter.config.normalCombo && fighter.config.normalCombo[fighter.comboStep]);
        if (step && step.startup > 0) {
          const t = fighter.stateTimer || 0;
          if (t < step.startup) {
            const p = t / step.startup;
            if (p < 0.6) {
              // 蓄力后仰微压缩
              const c = Math.sin((p / 0.6) * Math.PI * 0.5);
              sx *= 1 - 0.07 * c;
              sy *= 1 + 0.06 * c;
              offsetX = -5 * c;
              tilt = -0.09 * c;
            } else {
              // 加速甩出前倾（即将命中瞬间）
              const w = (p - 0.6) / 0.4;
              sx *= 0.93 + 0.17 * w;
              sy *= 1.06 - 0.12 * w;
              offsetX = -5 + 11 * w;
              tilt = -0.09 + 0.21 * w;
            }
          } else if (t < step.startup + 0.055) {
            // 命中爆发瞬间前冲拉伸定帧
            const snap = 1 - (t - step.startup) / 0.055;
            sx *= 1 + 0.11 * snap;
            sy *= 1 - 0.08 * snap;
            offsetX = 5 * snap;
            tilt = 0.08 * snap;
          }
        }
      }

      ctx.save();
      ctx.scale(fighter.facing, 1);
      ctx.translate(offsetX, offsetY);
      if (tilt !== 0) ctx.rotate(tilt);
      ctx.scale(sx, sy);
      ctx.imageSmoothingEnabled = false;

      const srcX = frame.col * sheet.cellW;
      const srcY = frame.row * sheet.cellH;
      const dstX = -sheet.centerX;
      const dstY = -sheet.footY;

      ctx.drawImage(
        sheet.img,
        srcX,
        srcY,
        sheet.cellW,
        sheet.cellH,
        dstX,
        dstY,
        sheet.cellW,
        sheet.cellH
      );

      // 受击闪白（复古街机纯白高光叠加）
      if (fighter.hitFlashTimer > 0) {
        const flashCanvas = this._getTintedSpriteCanvas(sheet, frame.row, frame.col, "#ffffff");
        if (flashCanvas) {
          const prevAlpha = ctx.globalAlpha;
          ctx.globalAlpha = prevAlpha * 0.82;
          ctx.drawImage(flashCanvas, dstX, dstY);
          ctx.globalAlpha = prevAlpha;
        }
      }

      ctx.restore();
    }

    _updateAmbient(dt, worldW, worldH) {
      this.envTime += dt;
      for (const m of this.ambientMotes) {
        m.x += (m.vx + Math.sin(this.envTime * 1.5 + m.phase) * 10) * dt;
        m.y += m.vy * dt;
        if (m.y < -20 || m.x < -30 || m.x > worldW + 30) {
          m.x = Math.random() * worldW;
          m.y = worldH + 10 + Math.random() * 30;
        }
      }
    }

    render(game, dt = 1 / 60) {
      const ctx = this.ctx;
      const shake = game.effects.getShakeOffset();
      const cam = game.camera || { x: 0, y: 0, zoom: 1 };
      const arena = StreetArena.CONFIG.arena;
      const maskW = game.onCover
        ? 0
        : (StreetArena.CONFIG.camera && StreetArena.CONFIG.camera.sideMaskWidth) || 0;
      const activeW = Math.max(320, this.width - maskW * 2);
      const worldW = arena.worldWidth || this.width;
      const worldH = arena.worldHeight || this.height;
      const viewW = activeW / cam.zoom;
      const viewH = this.height / cam.zoom;

      this._updateAmbient(dt, worldW, worldH);

      // 将震屏偏移叠加在摄影机坐标上，并限制在有效视野内不超出地图边界
      const rawCamX = cam.x - shake.x / cam.zoom;
      const rawCamY = cam.y - shake.y / cam.zoom;
      const clampedCamX = Math.max(0, Math.min(Math.max(0, worldW - viewW), rawCamX));
      const clampedCamY = Math.max(0, Math.min(Math.max(0, worldH - viewH), rawCamY));

      ctx.clearRect(0, 0, this.width, this.height);

      // ===== 1. 原生高清 1200×620 锐利渲染整个 2.5D 古早像素世界（无低分缩放大糊）=====
      ctx.save();
      if (maskW > 0) {
        ctx.beginPath();
        ctx.rect(maskW, 0, activeW, this.height);
        ctx.clip();
      }
      ctx.translate(maskW, 0);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-Math.round(clampedCamX), -Math.round(clampedCamY));

      // 背景与古早 90s 街机老街地板（3 身位 Y 轴）
      this._drawArenaBackground(ctx, game, worldW, worldH);

      // 地面光环、碎地裂隙与残影
      this._drawGroundRings(ctx, game.effects.rings);
      this._drawGroundCracks(ctx, game.effects.groundCracks);
      this._drawAfterimages(ctx, game.effects.afterimages);

      // 收集并按 Y 纵深排序渲染实体（斗士 + 飞行道具 + 脱身警示桶 + 宠物 + 岩柱）
      const drawables = [];
      for (const f of game.fighters) {
        drawables.push({ y: f.y, draw: () => this._drawFighter(ctx, f, game.showHitboxes) });
      }
      for (const p of game.projectiles) {
        drawables.push({ y: p.y, draw: () => this._drawProjectile(ctx, p, game.showHitboxes) });
      }
      for (const decoy of game.effects.decoys) {
        drawables.push({ y: decoy.y, draw: () => this._drawDecoy(ctx, decoy) });
      }
      for (const pet of game.effects.pets) {
        drawables.push({ y: pet.y - 1, draw: () => this._drawPetAttack(ctx, pet) });
      }
      for (const pl of game.effects.pillars) {
        drawables.push({ y: pl.y, draw: () => this._drawRockPillar(ctx, pl) });
      }

      drawables.sort((a, b) => a.y - b.y);
      for (const item of drawables) {
        item.draw();
      }

      // 落雷、道具专属像素爆发、斩击弧光、跨 Y 轴大剑裂空斩、巨型火拳、命中爆裂星光、粒子、暖光微尘与伤害飘字
      this._drawLightningBolts(ctx, game.effects.bolts);
      this._drawItemFx(ctx, game.effects.itemFx);
      this._drawSlashes(ctx, game.effects.slashes);
      this._drawCrossYSlashes(ctx, game.effects.crossYSlashes);
      this._drawGiantFists(ctx, game.effects.giantFists);
      this._drawImpactFlashes(ctx, game.effects.impactFlashes);
      this._drawParticles(ctx, game.effects.particles);
      this._drawAmbientForeground(ctx, worldW, worldH);
      this._drawFloatingTexts(ctx, game.effects.floatingTexts);

      ctx.restore();

      // ===== 左右黑边遮罩（古早街机框感，硬边暗色双线框）=====
      if (maskW > 0) {
        ctx.save();
        ctx.fillStyle = "#0e0a14";
        ctx.fillRect(0, 0, maskW, this.height);
        ctx.fillRect(this.width - maskW, 0, maskW, this.height);
        ctx.fillStyle = "#5c4238";
        ctx.fillRect(maskW - 3, 0, 3, this.height);
        ctx.fillRect(this.width - maskW, 0, 3, this.height);
        ctx.fillStyle = "#e6b86a";
        ctx.fillRect(maskW - 1, 0, 1, this.height);
        ctx.fillRect(this.width - maskW, 0, 1, this.height);
        ctx.restore();
      }

      // 超轻细腻复古扫线（保持画面通透明亮、不发灰不发糊）
      ctx.save();
      ctx.fillStyle = "rgba(12, 6, 18, 0.045)";
      for (let sy = 0; sy < this.height; sy += 4) {
        ctx.fillRect(0, sy, this.width, 1);
      }
      ctx.restore();

      // ===== 屏幕空间渲染（大招暗屏、全屏特写横幅与开局 3 秒倒计时）=====
      if (game.effects.cutIn) {
        ctx.save();
        ctx.fillStyle = "rgba(5, 8, 18, 0.62)";
        ctx.fillRect(0, 0, this.width, this.height);
        this._drawCutIn(ctx, game.effects.cutIn);
        ctx.restore();
      }

      if (!game.onCover && !game.onCharSelect && (game.countdownTimer > 0 || game.fightBannerTimer > 0)) {
        this._drawCountdown(ctx, game.countdownTimer, game.fightBannerTimer);
      }
    }

    _drawArenaBackground(ctx, game, worldW, worldH) {
      const w = worldW;
      const h = worldH;
      const arena = StreetArena.CONFIG.arena;
      const floorTop = arena.yMin - 28;
      const bleed = 42;

      // 1. 古早 90s 街机黄昏分层天幕（经典 16-bit 色带 + 像素抖动过渡，致敬 KOF97/怒之铁拳）
      const skyBands = [
        { y: -bleed, h: 72, color: "#1d1836" },
        { y: 30, h: 56, color: "#362047" },
        { y: 86, h: 64, color: "#652b48" },
        { y: 150, h: 72, color: "#9c3e40" },
        { y: 222, h: 72, color: "#d16b3b" },
        { y: 294, h: floorTop - 294 + 4, color: "#eeb05a" },
      ];
      for (let i = 0; i < skyBands.length; i++) {
        const b = skyBands[i];
        ctx.fillStyle = b.color;
        ctx.fillRect(-bleed, b.y, w + bleed * 2, b.h + 2);
        // 经典古早像素抖动衔接缝
        if (i > 0) {
          ctx.fillStyle = skyBands[i - 1].color;
          for (let dx = -bleed; dx < w + bleed; dx += 12) {
            ctx.fillRect(dx, b.y, 6, 4);
            ctx.fillRect(dx + 6, b.y + 4, 6, 3);
          }
        }
      }

      // 2. 缓慢飘动的复古黄昏像素晚霞云层
      const cloudShift = (this.envTime * 8) % (w + 260);
      const clouds = [
        { x: 120, y: 108, cw: 140, ch: 18 },
        { x: 460, y: 82, cw: 175, ch: 20 },
        { x: 820, y: 124, cw: 150, ch: 16 },
      ];
      for (const cl of clouds) {
        const cx = ((cl.x + cloudShift) % (w + 260)) - 130;
        ctx.fillStyle = "#f7cc7c";
        ctx.fillRect(cx + 18, cl.y, cl.cw - 36, 8);
        ctx.fillStyle = "#d97a4a";
        ctx.fillRect(cx, cl.y + 8, cl.cw, cl.ch - 6);
        ctx.fillStyle = "#8a3843";
        ctx.fillRect(cx + 12, cl.y + cl.ch, cl.cw - 24, 6);
      }

      // 3. 90年代老街砖楼天际线 + 屋顶水塔 + 暖黄钨丝灯窗
      const buildings = [
        { x: -12, bw: 102, bh: 178, body: "#2f2238", roof: "#4e3348", sign: "#e85d50" },
        { x: 96, bw: 82, bh: 136, body: "#3c293d", roof: "#5b3a4a", sign: null },
        { x: 184, bw: 118, bh: 202, body: "#281e33", roof: "#4b2e43", sign: "#f5b841" },
        { x: 308, bw: 92, bh: 148, body: "#3a273c", roof: "#593849", sign: null },
        { x: 406, bw: 132, bh: 214, body: "#2c2036", roof: "#4f3246", sign: "#57d1b6" },
        { x: 544, bw: 104, bh: 162, body: "#3e2b3e", roof: "#5e3d4c", sign: null },
        { x: 654, bw: 122, bh: 198, body: "#2b1f35", roof: "#4d3145", sign: "#f28c38" },
        { x: 782, bw: 90, bh: 144, body: "#3b283d", roof: "#5a3a4a", sign: null },
        { x: 878, bw: 124, bh: 186, body: "#2f2238", roof: "#503347", sign: "#e85d50" },
        { x: 1008, bw: 112, bh: 158, body: "#3a283d", roof: "#5a3b4b", sign: null },
      ];
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        const by = floorTop - b.bh;
        ctx.fillStyle = b.body;
        ctx.fillRect(b.x, by, b.bw, b.bh);
        ctx.fillStyle = b.roof;
        ctx.fillRect(b.x - 3, by, b.bw + 6, 8);
        // 屋顶老式木质水塔或天线
        if (i % 3 === 1) {
          ctx.fillStyle = "#22182b";
          ctx.fillRect(b.x + 22, by - 26, 30, 20);
          ctx.fillRect(b.x + 18, by - 32, 38, 6);
          ctx.fillRect(b.x + 26, by - 6, 4, 6);
          ctx.fillRect(b.x + 44, by - 6, 4, 6);
        }
        // 暖黄钨丝灯窗户
        for (let wy = by + 18; wy < floorTop - 64; wy += 22) {
          for (let wx = b.x + 12; wx < b.x + b.bw - 16; wx += 20) {
            const lit = (wx * 3 + wy + i * 7) % 5 !== 0;
            ctx.fillStyle = lit ? "#f7cf72" : "#1c1426";
            ctx.fillRect(wx, wy, 10, 12);
            if (lit) {
              ctx.fillStyle = "#d9823b";
              ctx.fillRect(wx, wy + 8, 10, 4);
            }
          }
        }
        // 复古霓虹灯箱横牌
        if (b.sign) {
          const blink = Math.sin(this.envTime * 3.5 + i * 2) > -0.65 ? 1 : 0.45;
          ctx.save();
          ctx.globalAlpha = blink;
          ctx.fillStyle = "#1a1121";
          ctx.fillRect(b.x + 14, by + 12, b.bw - 28, 12);
          ctx.fillStyle = b.sign;
          ctx.fillRect(b.x + 18, by + 16, b.bw - 36, 4);
          ctx.restore();
        }
      }

      // 4. 中央复古 90s 街机灯牌「ARCADE '96」+ 跑马灯泡边
      ctx.save();
      const signX = w * 0.5;
      const signY = floorTop - 134;
      ctx.fillStyle = "#24162b";
      ctx.fillRect(signX - 114, signY - 26, 228, 48);
      ctx.strokeStyle = "#f2b84b";
      ctx.lineWidth = 4;
      ctx.strokeRect(signX - 114, signY - 26, 228, 48);
      ctx.strokeStyle = "#d94e4e";
      ctx.lineWidth = 2;
      ctx.strokeRect(signX - 106, signY - 19, 212, 34);

      // 跑马灯像素小灯泡
      const bulbPhase = Math.floor(this.envTime * 6) % 2;
      for (let bx = signX - 108; bx <= signX + 108; bx += 18) {
        const isOn = (Math.floor(bx / 18) + bulbPhase) % 2 === 0;
        ctx.fillStyle = isOn ? "#fff3b0" : "#8c4a27";
        ctx.fillRect(bx - 2, signY - 28, 5, 5);
        ctx.fillRect(bx - 2, signY + 19, 5, 5);
      }

      ctx.font = "900 21px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#3a121c";
      ctx.fillText("STREET '96", signX + 3, signY + 1);
      ctx.fillStyle = "#ffe58f";
      ctx.fillText("STREET '96", signX, signY - 2);
      ctx.restore();

      // 5. 红砖老墙 + 复古海报 + 铁丝网 + 自动贩卖机 + 老式铁艺街灯
      ctx.save();
      // 红砖矮墙
      ctx.fillStyle = "#6e3836";
      ctx.fillRect(-bleed, floorTop - 44, w + bleed * 2, 44);
      ctx.fillStyle = "#4d2428";
      for (let by = floorTop - 44; by < floorTop; by += 11) {
        ctx.fillRect(-bleed, by, w + bleed * 2, 2);
        const shift = ((by / 11) % 2) * 14;
        for (let bx = -bleed + shift; bx < w + bleed; bx += 28) {
          ctx.fillRect(bx, by, 2, 11);
        }
      }
      // 砖墙水泥顶檐
      ctx.fillStyle = "#8a7a78";
      ctx.fillRect(-bleed, floorTop - 48, w + bleed * 2, 6);

      // 墙壁复古街机海报（纸黄/绯红/靛青）
      const posters = [
        { x: 145, w: 34, c1: "#f5d796", c2: "#c94238" },
        { x: 188, w: 28, c1: "#9bd6d1", c2: "#2d4c70" },
        { x: w - 260, w: 36, c1: "#f5d796", c2: "#d96b27" },
        { x: w - 214, w: 28, c1: "#e8a598", c2: "#5a2a47" },
      ];
      for (const ps of posters) {
        ctx.fillStyle = ps.c1;
        ctx.fillRect(ps.x, floorTop - 38, ps.w, 28);
        ctx.fillStyle = ps.c2;
        ctx.fillRect(ps.x + 4, floorTop - 34, ps.w - 8, 12);
        ctx.fillStyle = "#2b1d28";
        ctx.fillRect(ps.x + 4, floorTop - 18, ps.w - 10, 4);
      }

      // 左侧老式发光饮料自动贩卖机（古早日本/港风老街灵魂道具！）
      const vmX = 54;
      const vmY = floorTop - 86;
      ctx.fillStyle = "#a83232";
      ctx.fillRect(vmX, vmY, 44, 86);
      ctx.fillStyle = "#d94e4e";
      ctx.fillRect(vmX + 3, vmY + 3, 38, 80);
      ctx.fillStyle = "#fff1c1";
      ctx.fillRect(vmX + 7, vmY + 10, 30, 34); // 暖白陈列灯窗
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 4; col++) {
          ctx.fillStyle = col % 2 === 0 ? "#38bdf8" : "#f59e0b";
          ctx.fillRect(vmX + 10 + col * 6, vmY + 15 + row * 12, 4, 8);
        }
      }
      ctx.fillStyle = "#1f1524";
      ctx.fillRect(vmX + 8, vmY + 56, 28, 16); // 取货口

      // 右侧复古铁皮油桶 + 警示筒剪影
      const drX = w - 102;
      ctx.fillStyle = "#2d5a7b";
      ctx.fillRect(drX, floorTop - 48, 30, 48);
      ctx.fillStyle = "#4c89b0";
      ctx.fillRect(drX + 4, floorTop - 44, 10, 40);
      ctx.fillStyle = "#1a344a";
      ctx.fillRect(drX, floorTop - 34, 30, 4);
      ctx.fillRect(drX, floorTop - 18, 30, 4);

      // 铁丝网围栏
      ctx.strokeStyle = "rgba(214, 198, 186, 0.24)";
      ctx.lineWidth = 2;
      const fenceTop = floorTop - 102;
      const fenceBot = floorTop - 48;
      for (let fx = -bleed; fx < w + bleed + 80; fx += 22) {
        ctx.beginPath();
        ctx.moveTo(fx, fenceTop);
        ctx.lineTo(fx - 44, fenceBot);
        ctx.moveTo(fx - 44, fenceTop);
        ctx.lineTo(fx, fenceBot);
        ctx.stroke();
      }
      ctx.fillStyle = "#4d434f";
      ctx.fillRect(-bleed, fenceTop - 2, w + bleed * 2, 5);

      // 古早铸铁暖黄街灯 + 柔和暖光锥
      for (let x = 135; x < w; x += 260) {
        const flicker = 0.9 + Math.sin(this.envTime * 3.1 + x) * 0.1;
        ctx.fillStyle = "#2f2636";
        ctx.fillRect(x - 4, fenceTop - 36, 8, floorTop - fenceTop + 36);
        ctx.fillStyle = "#4d3e52";
        ctx.fillRect(x - 14, fenceTop - 44, 28, 10);
        ctx.fillStyle = "#ffe596";
        ctx.fillRect(x - 10, fenceTop - 36, 20, 6);

        ctx.fillStyle = `rgba(255, 224, 138, ${0.14 * flicker})`;
        ctx.beginPath();
        ctx.moveTo(x - 12, fenceTop - 30);
        ctx.lineTo(x + 12, fenceTop - 30);
        ctx.lineTo(x + 74, floorTop + 88);
        ctx.lineTo(x - 74, floorTop + 88);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 6. 古早怀旧柏油老街 + 水泥路牙地板（暖灰石砖分层）
      ctx.fillStyle = "#7a6d6e";
      ctx.fillRect(-bleed, floorTop, w + bleed * 2, 16); // 水泥人行道边缘
      ctx.fillStyle = "#594f57";
      ctx.fillRect(-bleed, floorTop + 16, w + bleed * 2, 74);
      ctx.fillStyle = "#473e47";
      ctx.fillRect(-bleed, floorTop + 90, w + bleed * 2, 82);
      ctx.fillStyle = "#342d36";
      ctx.fillRect(-bleed, floorTop + 172, w + bleed * 2, h - (floorTop + 172) + bleed);

      // 复古像素地砖缝与路面井盖细节
      ctx.save();
      const lanes = arena.laneCount || 3;
      const laneH = (arena.yMax - arena.yMin) / lanes;
      for (let i = 0; i < lanes; i++) {
        if (i % 2 === 1) {
          ctx.fillStyle = "rgba(255, 232, 185, 0.05)";
          ctx.fillRect(
            arena.xMin - 24,
            arena.yMin + i * laneH,
            arena.xMax - arena.xMin + 48,
            laneH
          );
        }
      }

      // 褪色暖黄油漆 3 身位引导线
      ctx.fillStyle = "rgba(245, 212, 135, 0.24)";
      for (let i = 0; i <= lanes; i++) {
        const y = Math.round(arena.yMin + laneH * i);
        ctx.fillRect(arena.xMin - 24, y, arena.xMax - arena.xMin + 48, 3);
      }

      // 透视石板纵线
      const cols = 10;
      const vanishX = w * 0.5;
      ctx.strokeStyle = "rgba(30, 22, 34, 0.35)";
      ctx.lineWidth = 2;
      for (let i = 0; i <= cols; i++) {
        const topX = arena.xMin + ((arena.xMax - arena.xMin) * i) / cols;
        const botX = vanishX + (topX - vanishX) * 1.16;
        ctx.beginPath();
        ctx.moveTo(topX, floorTop + 16);
        ctx.lineTo(botX, h + bleed);
        ctx.stroke();
      }

      // 老街路面复古圆井盖
      ctx.fillStyle = "#2b242e";
      ctx.beginPath();
      ctx.ellipse(w * 0.26, arena.yMin + laneH * 1.5, 28, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#6e616b";
      ctx.lineWidth = 2;
      ctx.stroke();

      // 中央老街粉笔/油漆 KO 竞技圆环
      const centerY = (arena.yMin + arena.yMax) * 0.5;
      ctx.strokeStyle = "rgba(245, 198, 106, 0.34)";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(w * 0.5, centerY, 130, 42, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "rgba(217, 78, 78, 0.3)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(w * 0.5, centerY, 92, 28, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.font = "900 24px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "rgba(255, 232, 185, 0.16)";
      ctx.fillText("KO", w * 0.5, centerY + 1);

      // 左右老式红白相间街区隔离警示栏边界
      const leftBound = arena.xMin - 28;
      const rightBound = arena.xMax + 28;
      const barH = arena.yMax - arena.yMin + 24;
      for (const bx of [leftBound - 7, rightBound - 2]) {
        ctx.fillStyle = "#f2e8d5";
        ctx.fillRect(bx, arena.yMin - 18, 9, barH);
        ctx.fillStyle = "#c93b3b";
        for (let sy = arena.yMin - 14; sy < arena.yMin - 18 + barH; sy += 20) {
          ctx.fillRect(bx, sy, 9, 10);
        }
      }

      ctx.strokeStyle = "rgba(245, 200, 110, 0.32)";
      ctx.lineWidth = 2;
      ctx.setLineDash([12, 8]);
      ctx.strokeRect(
        leftBound,
        arena.yMin,
        rightBound - leftBound,
        arena.yMax - arena.yMin
      );
      ctx.restore();
    }

    _drawAmbientForeground(ctx) {
      ctx.save();
      for (const m of this.ambientMotes) {
        const alpha = 0.3 + Math.sin(this.envTime * 2.4 + m.phase) * 0.2;
        ctx.fillStyle = m.warm
          ? `rgba(255, 218, 138, ${alpha})`
          : `rgba(255, 160, 122, ${alpha * 0.9})`;
        ctx.fillRect(Math.round(m.x), Math.round(m.y), m.size, m.size);
      }
      ctx.restore();
    }

    _drawFighter(ctx, fighter, showHitboxes) {
      const screenX = fighter.x;
      const screenY = fighter.y - fighter.z;
      const f = fighter.facing;
      const colors = fighter.config.colors;

      // 1. 地面阴影（永远贴在 y 轴地面上，随高度 z 缩放）
      const shadowScale = Math.max(0.42, 1 - fighter.z / 340);
      ctx.save();
      ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
      ctx.beginPath();
      ctx.ellipse(
        fighter.x,
        fighter.y + 4,
        34 * shadowScale,
        12 * shadowScale,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();

      // 脚下 1P/2P 阵营光圈（在 Y 轴混战中一眼分清自己位置）
      ctx.strokeStyle =
        fighter.slot === "p1"
          ? "rgba(56, 189, 248, 0.55)"
          : "rgba(251, 146, 60, 0.55)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(fighter.x, fighter.y + 4, 30, 10, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // 2. 角色本体（动态多段关键帧姿态 + 打击挤压拉伸 + 卡肉受击高频横抖）
      ctx.save();
      const vibX =
        fighter.hitShakeTimer > 0
          ? Math.sin(this.envTime * 135) * (fighter.hitFlashTimer > 0 ? 6.5 : 3.2)
          : 0;
      ctx.translate(screenX + vibX, screenY);

      // 幻影闪袭隐身阶段淡化处理
      if (fighter.state === "skill1" && fighter.config.skill1.type === "shadow_blink" && fighter.stateTimer < fighter.config.skill1.blinkTime) {
        ctx.globalAlpha = 0.2;
      }

      // 无敌闪烁效果
      if (fighter.isInvulnerable() && fighter.state !== "ultimate" && fighter.state !== "dead") {
        ctx.globalAlpha = Math.sin(fighter.animTime * 40) > 0 ? 0.5 : 0.92;
      }

      // 黄保护或霸体金色光晕
      if (fighter.isProtected || fighter.superArmorTimer > 0) {
        ctx.shadowColor = fighter.superArmorTimer > 0 ? "#f59e0b" : "#fde047";
        ctx.shadowBlur = fighter.superArmorTimer > 0 ? 22 : 18;
      }

      // 一技能位移结束后 1 秒强化阶段：在人物背后先绘金青旋涡后半圈
      const showWindSwirl = fighter.skill1EnhanceTimer > 0 && fighter.state !== "skill1";
      if (showWindSwirl) {
        this._drawWindSwirlAura(ctx, fighter, "back");
      }

      const spriteSheet = this.spriteSheets && this.spriteSheets[fighter.config.id];
      if (spriteSheet && spriteSheet.loaded) {
        this._drawSpriteFighter(ctx, fighter, spriteSheet);
        ctx.scale(f, 1);
      } else {
      // 计算动作姿态关键帧参数
      const dur = Math.max(0.05, fighter.stateDuration || 0.35);
      const prog = Math.min(1, Math.max(0, fighter.stateTimer / dur));
      let torsoLean = 0;
      let bodyOffsetY = 0;
      let scaleX = 1;
      let scaleY = 1;
      let frontLegX = 10;
      let frontLegY = -4;
      let backLegX = -10;
      let backLegY = -4;
      let frontArmX = 15;
      let frontArmY = -48;
      let backArmX = -10;
      let backArmY = -46;
      let weaponAngle = -0.55;
      let isWindupGlint = false;

      // 落地挤压回弹（Squash & Stretch）
      if (fighter.landSquashTimer > 0) {
        const sq = fighter.landSquashTimer / 0.14;
        scaleX = 1 + 0.16 * sq;
        scaleY = 1 - 0.15 * sq;
      }

      if (fighter.state === "knockdown" || fighter.state === "dead") {
        ctx.translate(0, -14);
        ctx.rotate(-f * Math.PI * 0.46);
      } else if (fighter.state === "airborne") {
        ctx.translate(0, -40);
        ctx.rotate(-f * (0.35 + Math.sin(fighter.animTime * 10) * 0.18));
        ctx.translate(0, 40);
        frontLegX = 12; frontLegY = -14;
        backLegX = -14; backLegY = -10;
        frontArmX = 16; frontArmY = -66;
        backArmX = -18; backArmY = -62;
      } else if (fighter.state === "hitstun") {
        torsoLean = -0.22;
        bodyOffsetY = 2;
        frontArmX = 8; frontArmY = -60;
        backArmX = -16; backArmY = -58;
        scaleX = 0.94; scaleY = 1.06;
      } else if (fighter.state === "wakeup") {
        bodyOffsetY = (1 - prog) * 14;
        scaleY = 0.85 + prog * 0.15;
        scaleX = 1.12 - prog * 0.12;
      } else if (fighter.state === "idle") {
        const bounce = Math.sin(fighter.animTime * 6.5);
        bodyOffsetY = bounce * 2.4;
        frontArmX = 16 + bounce * 2;
        frontArmY = -48 + bounce * 2.5;
        backArmX = -8 - bounce * 1.5;
        backArmY = -46 - bounce * 2;
        weaponAngle = -0.6 + bounce * 0.08;
      } else if (fighter.state === "move") {
        const wCycle = Math.sin(fighter.animTime * 18);
        const wCos = Math.cos(fighter.animTime * 18);
        torsoLean = 0.16;
        bodyOffsetY = Math.abs(wCycle) * -4;
        frontLegX = 10 + wCycle * 16;
        frontLegY = -4 - Math.max(0, wCos) * 7;
        backLegX = -10 - wCycle * 16;
        backLegY = -4 - Math.max(0, -wCos) * 7;
        frontArmX = 14 - wCycle * 12;
        frontArmY = -46 + wCos * 4;
        backArmX = -10 + wCycle * 12;
        backArmY = -46 - wCos * 4;
        weaponAngle = -0.35 + wCycle * 0.22;
      } else if (fighter.state === "attack") {
        const stepSpec = fighter.activeBackSlash || fighter.activeFollowUpAttack || fighter.config.normalCombo[fighter.comboStep] || {};
        const inWindup = fighter.stateTimer < (stepSpec.startup || 0.06);
        const inActive = !inWindup && fighter.stateTimer <= (stepSpec.activeEnd || 0.16);
        const pose = stepSpec.animPose || (fighter.comboStep === 0 ? "jab" : fighter.comboStep === 1 ? "kick" : fighter.comboStep === 2 ? "uppercut" : "heavySmash");

        if (pose === "dashSlash") {
          // 苍岚一技能派生：疾风突斩（极速贴地突进 + 大弧度顺劈斩）
          isWindupGlint = inWindup;
          torsoLean = inWindup ? -0.18 : inActive ? 0.42 : 0.16;
          bodyOffsetY = inActive ? 6 : 2;
          scaleX = inActive ? 1.2 : 1.02;
          scaleY = inActive ? 0.86 : 0.98;
          frontArmX = inWindup ? -10 : inActive ? 42 : 28;
          frontArmY = inWindup ? -68 : inActive ? -48 : -52;
          backArmX = -24;
          backArmY = -48;
          frontLegX = 24;
          backLegX = -22;
          weaponAngle = inWindup ? -2.3 : inActive ? 0.25 : 0.55;
        } else if (pose === "jab") {
          torsoLean = inWindup ? -0.1 : inActive ? 0.18 : 0.06;
          frontArmX = inWindup ? 4 : inActive ? 34 : 20;
          frontArmY = -54;
          backArmX = inActive ? -16 : -8;
          backArmY = -46;
          frontLegX = inActive ? 16 : 10;
          weaponAngle = inWindup ? -1.1 : 0.05;
        } else if (pose === "kick") {
          torsoLean = inWindup ? 0.08 : inActive ? -0.22 : -0.06;
          frontLegX = inWindup ? 4 : inActive ? 32 : 16;
          frontLegY = inWindup ? -8 : inActive ? -34 : -10;
          backLegX = -10;
          frontArmX = inActive ? 24 : 12;
          frontArmY = -52;
          backArmX = -18; backArmY = -42;
          weaponAngle = inActive ? 0.25 : -0.8;
        } else if (pose === "uppercut") {
          torsoLean = inWindup ? 0.15 : inActive ? -0.14 : -0.04;
          bodyOffsetY = inWindup ? 7 : inActive ? -8 : -2;
          scaleX = inWindup ? 1.12 : inActive ? 0.9 : 1;
          scaleY = inWindup ? 0.88 : inActive ? 1.14 : 1;
          frontArmX = inWindup ? 6 : inActive ? 26 : 18;
          frontArmY = inWindup ? -34 : inActive ? -84 : -68;
          backArmX = -14; backArmY = -44;
          weaponAngle = inWindup ? 0.8 : -1.45;
        } else if (pose === "slide") {
          // 苍岚 4A：低身高速滑步穿身铲
          torsoLean = inWindup ? 0.15 : 0.42;
          bodyOffsetY = 14;
          scaleX = 1.16; scaleY = 0.86;
          frontLegX = 34; frontLegY = -8;
          backLegX = -18; backLegY = -4;
          frontArmX = 28; frontArmY = -40;
          backArmX = -22; backArmY = -48;
          weaponAngle = -0.2;
        } else if (pose === "spinFinish") {
          // 苍岚 5A：360° 回身大旋棍终结
          const spin = inActive ? Math.sin(prog * Math.PI * 3) : 0;
          torsoLean = inWindup ? -0.24 : 0.22 * (spin >= 0 ? 1 : -1);
          frontArmX = inWindup ? -14 : 36;
          frontArmY = -52;
          backArmX = -24; backArmY = -54;
          weaponAngle = inWindup ? -2.2 : prog * Math.PI * 4;
        } else if (pose === "palmPush" || pose === "firePunch") {
          // 赤焰 3A/4A：双掌爆炎推击 & 发射短程火弹
          torsoLean = inWindup ? -0.2 : inActive ? 0.28 : 0.1;
          scaleX = inActive ? 1.12 : 1;
          frontArmX = inWindup ? -6 : inActive ? 38 : 24;
          frontArmY = -54;
          backArmX = inWindup ? -12 : inActive ? 30 : 14;
          backArmY = -46;
          frontLegX = 18; backLegX = -16;
          weaponAngle = 0.05;
        } else if (pose === "backflipThrow") {
          // 影牙 3A：后跳腾空甩出霓虹飞盘
          torsoLean = inWindup ? 0.12 : -0.34;
          bodyOffsetY = inActive ? -14 : -4;
          frontArmX = inWindup ? -10 : 34;
          frontArmY = -58;
          backArmX = -20; backArmY = -42;
          frontLegX = 14; frontLegY = -16;
          backLegX = -12; backLegY = -12;
          weaponAngle = 0.15;
        } else if (pose === "blinkSlash") {
          // 影牙 4A：瞬影切入双刃交叉斩
          torsoLean = 0.34;
          scaleX = 1.14; scaleY = 0.9;
          frontArmX = 36; frontArmY = -50;
          backArmX = 20; backArmY = -64;
          frontLegX = 20; backLegX = -22;
          weaponAngle = 0.3;
        } else if (pose === "elbowRam") {
          // 磐岳 2A：重装双臂铁肘冲撞挑飞
          torsoLean = inWindup ? -0.18 : 0.26;
          bodyOffsetY = inActive ? -5 : 2;
          scaleX = 1.12; scaleY = 0.95;
          frontArmX = inWindup ? 2 : 28;
          frontArmY = inWindup ? -44 : -66;
          backArmX = inActive ? 18 : -8;
          backArmY = -56;
          weaponAngle = -1.1;
        } else if (pose === "groundSlam") {
          // 磐岳 3A：霸体高举双拳 -> 裂地重锤砸地
          isWindupGlint = inWindup;
          torsoLean = inWindup ? -0.22 : inActive ? 0.36 : 0.18;
          bodyOffsetY = inWindup ? -6 : inActive ? 8 : 3;
          scaleX = inActive ? 1.2 : 0.94;
          scaleY = inActive ? 0.84 : 1.08;
          frontArmX = inWindup ? 6 : 34;
          frontArmY = inWindup ? -92 : -22;
          backArmX = inWindup ? -4 : 26;
          backArmY = inWindup ? -88 : -24;
          frontLegX = 20; backLegX = -18;
          weaponAngle = inWindup ? -1.8 : 0.95;
        } else {
          // 默认重击砸劈 (heavySmash)
          torsoLean = inWindup ? -0.26 : inActive ? 0.3 : 0.12;
          bodyOffsetY = inWindup ? 4 : inActive ? -3 : 2;
          scaleX = inActive ? 1.14 : 1;
          scaleY = inActive ? 0.92 : 1;
          frontArmX = inWindup ? -12 : inActive ? 38 : 26;
          frontArmY = inWindup ? -78 : inActive ? -44 : -46;
          backArmX = inWindup ? -18 : -12;
          backArmY = -50;
          frontLegX = inActive ? 20 : 12;
          backLegX = inActive ? -18 : -10;
          weaponAngle = inWindup ? -2.2 : inActive ? 0.45 : 0.2;
        }
      } else if (fighter.state === "skill1" || fighter.state === "skill2") {
        const spec = fighter.config[fighter.state];
        const startup = spec.startup || spec.fireTime || spec.hit1Start || 0.08;
        const inWindup = fighter.stateTimer < startup;
        isWindupGlint = inWindup;

        if (spec.type === "counter_stance") {
          // 磐岳一技能：原地重装双臂招架防御 -> 受击触发前方大范围重锤反击
          if (!fighter.counterTriggered) {
            torsoLean = -0.06;
            bodyOffsetY = 6;
            scaleX = 1.06;
            scaleY = 0.95;
            frontArmX = 18;
            frontArmY = -66;
            backArmX = 12;
            backArmY = -56;
            frontLegX = 16;
            backLegX = -16;
            weaponAngle = -1.45;
          } else {
            const wind = fighter.stateTimer < (spec.counterStartup || 0.08);
            isWindupGlint = wind;
            torsoLean = wind ? -0.26 : 0.42;
            bodyOffsetY = wind ? -6 : 9;
            scaleX = wind ? 0.94 : 1.24;
            scaleY = wind ? 1.1 : 0.82;
            frontArmX = wind ? -8 : 42;
            frontArmY = wind ? -88 : -24;
            backArmX = wind ? -14 : 32;
            backArmY = wind ? -84 : -26;
            frontLegX = 24;
            backLegX = -22;
            weaponAngle = wind ? -1.85 : 0.95;
          }
        } else if (spec.type === "ground_shatter_punch") {
          // 赤焰一技能：高举火拳蓄力 -> 猛砸前方地面轰碎路面
          const st = fighter.skill1Enhanced ? spec.enhancedStartup : spec.startup;
          const wind = fighter.stateTimer < st;
          isWindupGlint = wind;
          torsoLean = wind ? -0.24 : 0.42;
          bodyOffsetY = wind ? -6 : 10;
          scaleX = wind ? 0.94 : 1.22;
          scaleY = wind ? 1.1 : 0.82;
          frontArmX = wind ? 8 : 38;
          frontArmY = wind ? -94 : -14;
          backArmX = wind ? -14 : -18;
          backArmY = wind ? -72 : -54;
          frontLegX = 22;
          backLegX = -20;
          weaponAngle = wind ? -1.8 : 1.05;
        } else if (spec.type === "grab_flame_combo") {
          // 赤焰二技能：前冲抓取 -> 燃焰连续三记爆燃重拳
          if (!fighter.grabSuccess) {
            torsoLean = 0.34;
            bodyOffsetY = 4;
            frontArmX = 36; frontArmY = -56;
            backArmX = 24; backArmY = -48;
            frontLegX = 20; backLegX = -20;
            weaponAngle = 0.05;
          } else {
            const gElapsed = fighter.stateTimer - (fighter.grabTime || 0);
            const p3Delay = spec.punches[2].delay;
            const p2Delay = spec.punches[1].delay;
            if (gElapsed >= p3Delay) {
              // 第3拳：爆炎升龙重拳
              torsoLean = -0.14;
              bodyOffsetY = -8;
              scaleX = 0.92; scaleY = 1.16;
              frontArmX = 34; frontArmY = -88;
              backArmX = -16; backArmY = -44;
              weaponAngle = -1.4;
            } else if (gElapsed >= p2Delay) {
              // 第2拳：左拳横扫爆击
              torsoLean = 0.28;
              frontArmX = -10; frontArmY = -52;
              backArmX = 38; backArmY = -54;
              weaponAngle = 0.1;
            } else {
              // 第1拳：右拳直轰
              torsoLean = 0.28;
              frontArmX = 38; frontArmY = -54;
              backArmX = -12; backArmY = -48;
              weaponAngle = 0.08;
            }
          }
        } else if (spec.type === "omni_dash_stance") {
          // 苍岚一技能：疾风滑步（低重心高速滑行 + 球棒横收腰侧蓄势）
          isWindupGlint = true;
          torsoLean = 0.36;
          bodyOffsetY = 9;
          scaleX = 1.16;
          scaleY = 0.88;
          frontLegX = 22;
          frontLegY = -4;
          backLegX = -26;
          backLegY = -10;
          frontArmX = 14;
          frontArmY = -44;
          backArmX = -24;
          backArmY = -52;
          weaponAngle = -2.45;
        } else if (spec.type === "multi_dash" || spec.type === "lightning_charge") {
          const inPhase2 = spec.type === "multi_dash" && fighter.stateTimer >= spec.secondHitStart;
          torsoLean = inWindup ? -0.2 : inPhase2 ? -0.18 : 0.36;
          bodyOffsetY = inWindup ? 6 : 4;
          scaleX = inWindup ? 0.92 : 1.15;
          scaleY = inWindup ? 1.08 : 0.9;
          frontArmX = inWindup ? -8 : inPhase2 ? -24 : 38;
          frontArmY = inPhase2 ? -56 : -52;
          backArmX = inPhase2 ? 28 : -20;
          backArmY = -48;
          frontLegX = 18; backLegX = -20;
          weaponAngle = inWindup ? -1.8 : inPhase2 ? -2.6 : 0.12;
        } else if (spec.type === "leap_slam") {
          const inAir = fighter.stateTimer < spec.leapDuration;
          torsoLean = inAir ? 0.22 : 0.34;
          bodyOffsetY = inAir ? -4 : 6;
          frontArmX = inAir ? 14 : 30;
          frontArmY = inAir ? -84 : -26;
          backArmX = inAir ? 8 : 22;
          backArmY = inAir ? -80 : -28;
          frontLegX = inAir ? 14 : 18;
          frontLegY = inAir ? -16 : -4;
          backLegX = -16;
          weaponAngle = inAir ? -1.8 : 0.85;
        } else if (spec.type === "greatblade_dash") {
          const t = fighter.stateTimer;
          if (fighter.skill2BurstActive && spec.burstSlash) {
            // 爆体真身跨 Y 轴瞬移斩：摇杆方向低身高速突进蓄剑 -> 到达瞬间挥出巨剑重斩
            const bs = spec.burstSlash;
            if (t < (bs.dashEnd || bs.startup)) {
              isWindupGlint = true;
              torsoLean = 0.38;
              bodyOffsetY = 8;
              scaleX = 1.18;
              scaleY = 0.86;
              frontArmX = -10;
              frontArmY = -66;
              backArmX = -22;
              backArmY = -50;
              frontLegX = 24;
              backLegX = -26;
              weaponAngle = -2.28;
            } else {
              const p = Math.max(0, Math.min(1, (t - bs.startup) / 0.14));
              torsoLean = 0.38;
              bodyOffsetY = 5;
              scaleX = 1.16;
              scaleY = 0.9;
              frontArmX = 42;
              frontArmY = -64 + p * 32;
              backArmX = 22;
              backArmY = -56 + p * 24;
              frontLegX = 26;
              backLegX = -24;
              weaponAngle = -1.65 + p * 2.4;
            }
          } else {
            // 磐岳常态二技能：幻化巨型大刀 -> 高速前冲拖刀斩 -> 终点大刀顺劈重斩
            if (t < spec.dashStart) {
              isWindupGlint = true;
              torsoLean = -0.22;
              bodyOffsetY = 5;
              scaleX = 0.94;
              scaleY = 1.06;
              frontArmX = -10;
              frontArmY = -74;
              backArmX = 16;
              backArmY = -56;
              frontLegX = 14;
              backLegX = -18;
              weaponAngle = -2.25;
            } else if (t < spec.hit2Start) {
              const p1 = Math.max(0, Math.min(1, (t - spec.dashStart) / Math.max(0.01, spec.hit2Start - spec.dashStart)));
              torsoLean = 0.42;
              bodyOffsetY = 7;
              scaleX = 1.18;
              scaleY = 0.88;
              frontArmX = 36;
              frontArmY = -48;
              backArmX = -22;
              backArmY = -50;
              frontLegX = 24;
              backLegX = -24;
              weaponAngle = -0.45 + p1 * 0.72;
            } else {
              const p2 = Math.max(0, Math.min(1, (t - spec.hit2Start) / 0.16));
              torsoLean = 0.36;
              bodyOffsetY = 5;
              scaleX = 1.16;
              scaleY = 0.9;
              frontArmX = 40;
              frontArmY = -46 + p2 * 8;
              backArmX = -24;
              backArmY = -50;
              frontLegX = 24;
              backLegX = -22;
              weaponAngle = -1.15 + p2 * 1.65;
            }
          }
        } else if (spec.type === "uppercut_rush") {
          const inHit2 = fighter.stateTimer >= spec.hit2Start;
          torsoLean = inHit2 ? 0.28 : -0.14;
          bodyOffsetY = inHit2 ? 4 : -10;
          scaleY = inHit2 ? 0.9 : 1.15;
          frontArmX = inHit2 ? 32 : 22;
          frontArmY = inHit2 ? -34 : -88;
          backArmX = -14; backArmY = -48;
          frontLegY = inHit2 ? -4 : -18;
          weaponAngle = inHit2 ? 0.7 : -1.55;
        } else {
          // 飞行道具 / 瞬身背刺：拉弓蓄力 -> 爆发推掌/双刃突刺
          torsoLean = inWindup ? -0.18 : 0.22;
          frontArmX = inWindup ? -6 : 34;
          frontArmY = -54;
          backArmX = inWindup ? -14 : 22;
          backArmY = -48;
          weaponAngle = inWindup ? -1.6 : 0.1;
        }
      } else if (fighter.state === "ultimate") {
        const ultStyle = fighter.config.ultimate.style || "dash_flurry";
        const flurry = Math.sin(fighter.animTime * 36);
        if (ultStyle === "grab_giant_fist") {
          // 赤焰两阶段大招：一阶段前冲擒拿 -> 蓄力聚火 -> 二阶段直轰巨型火拳
          if (fighter.ultStage === 0) {
            torsoLean = 0.42;
            bodyOffsetY = 6;
            scaleX = 1.18; scaleY = 0.88;
            frontArmX = 40; frontArmY = -54;
            backArmX = 26; backArmY = -46;
            frontLegX = 24; backLegX = -24;
            weaponAngle = 0.05;
          } else if (fighter.ultStage === 1) {
            isWindupGlint = true;
            torsoLean = -0.26;
            bodyOffsetY = 5;
            scaleX = 0.94; scaleY = 1.06;
            frontArmX = -16; frontArmY = -52 + flurry * 3;
            backArmX = 26; backArmY = -58;
            frontLegX = 18; backLegX = -22;
            weaponAngle = -2.4;
          } else {
            torsoLean = 0.36;
            bodyOffsetY = 3;
            scaleX = 1.2; scaleY = 0.88;
            frontArmX = 44; frontArmY = -54;
            backArmX = -22; backArmY = -48;
            frontLegX = 24; backLegX = -22;
            weaponAngle = 0.05;
          }
        } else if (ultStyle === "clone_flurry") {
          // 苍岚：分身残影乱舞本体压阵架势（前段蓄势分身连发，终结段挥棒收招）
          const isFinish = prog > 0.72;
          torsoLean = isFinish ? 0.34 : 0.24;
          bodyOffsetY = isFinish ? 4 : 8;
          scaleX = isFinish ? 1.15 : 1.08;
          scaleY = isFinish ? 0.9 : 0.92;
          frontArmX = isFinish ? 38 : 14 + flurry * 6;
          frontArmY = isFinish ? -52 : -46;
          backArmX = isFinish ? -24 : -22;
          backArmY = -48;
          frontLegX = 20;
          backLegX = -22;
          weaponAngle = isFinish ? 0.25 : -2.35 + flurry * 0.2;
        } else if (ultStyle === "dash_flurry") {
          // 苍岚：音速风暴高速前倾压低突刺姿态
          torsoLean = prog > 0.72 ? -0.22 : 0.4;
          bodyOffsetY = 5;
          scaleX = 1.18; scaleY = 0.88;
          frontArmX = 38; frontArmY = -50 + flurry * 10;
          backArmX = -24; backArmY = -46;
          frontLegX = 20; backLegX = -22;
          weaponAngle = prog > 0.72 ? -1.4 : 0.1 + flurry * 0.35;
        } else if (ultStyle === "lightning_barrage") {
          // 赤焰：双臂高举引雷 -> 终结爆发轰地
          const isFinish = prog > 0.7;
          torsoLean = isFinish ? 0.32 : -0.14;
          bodyOffsetY = isFinish ? 4 : -6 + flurry * 2;
          frontArmX = isFinish ? 34 : 18;
          frontArmY = isFinish ? -32 : -90;
          backArmX = isFinish ? 24 : -18;
          backArmY = isFinish ? -34 : -86;
          weaponAngle = isFinish ? 0.7 : -1.5;
        } else if (ultStyle === "shadow_ambush") {
          // 影牙：鬼魅瞬移双刃交错背刺姿态
          torsoLean = 0.32;
          scaleX = 1.12; scaleY = 0.92;
          frontArmX = 34 + flurry * 8; frontArmY = -52;
          backArmX = 22 - flurry * 8; backArmY = -62;
          frontLegX = 18; backLegX = -20;
          weaponAngle = flurry * 0.8;
        } else if (ultStyle === "seismic_quake") {
          // 磐岳：高空蓄力跃起 -> 连续双拳砸地震碎路面
          const inAir = fighter.stateTimer < 0.24;
          torsoLean = inAir ? 0.18 : 0.38;
          bodyOffsetY = inAir ? -8 : 8;
          scaleX = inAir ? 0.92 : 1.22;
          scaleY = inAir ? 1.12 : 0.82;
          frontArmX = inAir ? 14 : 34;
          frontArmY = inAir ? -90 : -20;
          backArmX = inAir ? -8 : 24;
          backArmY = inAir ? -88 : -22;
          frontLegX = 22; backLegX = -20;
          weaponAngle = inAir ? -1.7 : 0.95;
        } else {
          torsoLean = prog > 0.7 ? -0.16 : 0.14 + flurry * 0.12;
          bodyOffsetY = -4 + Math.abs(flurry) * -4;
          frontArmX = 28 + flurry * 10;
          frontArmY = -58 + flurry * 16;
          backArmX = prog > 0.7 ? -26 : -14 - flurry * 8;
          backArmY = -54 - flurry * 12;
          weaponAngle = flurry * 1.1;
        }
      } else if (fighter.state === "item" || fighter.state === "pet") {
        torsoLean = -0.08;
        frontArmX = 22;
        frontArmY = -72;
        backArmX = -14;
        backArmY = -44;
        weaponAngle = -1.2;
      }

      ctx.scale(f * scaleX, scaleY);
      ctx.translate(0, bodyOffsetY);
      ctx.rotate(torsoLean);

      const isAttacking =
        fighter.state === "attack" ||
        fighter.state === "skill1" ||
        fighter.state === "skill2" ||
        fighter.state === "ultimate";

      const bodyColor = fighter.hitFlashTimer > 0 ? "#ffffff" : colors.secondary;
      const trimColor = fighter.hitFlashTimer > 0 ? "#ffffff" : colors.primary;
      const ink = "#160d1f";
      const charId = fighter.config.id;

      // 街头外套飘带 / 卫衣帽绳（带复古深色像素描边，轮廓锐利）
      const scarfWave = Math.sin(fighter.animTime * (isAttacking ? 24 : 14)) * (isAttacking ? 10 : 6);
      ctx.lineCap = "square";
      ctx.strokeStyle = ink;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(-8, -58);
      ctx.quadraticCurveTo(-24, -54 + scarfWave, -38, -44 + scarfWave * 1.3);
      ctx.stroke();
      ctx.strokeStyle = colors.scarf;
      ctx.lineWidth = 4;
      ctx.stroke();

      // 后手臂（深色硬描边 + 夹克袖 + 护腕拳头）
      ctx.lineCap = "round";
      ctx.strokeStyle = ink;
      ctx.lineWidth = 11.5;
      ctx.beginPath();
      ctx.moveTo(-6, -55);
      ctx.lineTo(backArmX, backArmY);
      ctx.stroke();
      ctx.strokeStyle = bodyColor;
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.fillStyle = trimColor;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(backArmX, backArmY, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 燃焰强化态：后拳套熊熊冒火
      if (fighter.flameBuffTimer > 0) {
        const fl = Math.sin(fighter.animTime * 28) * 3;
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(backArmX - 8, backArmY - 11 - fl, 16, 15);
        ctx.fillStyle = "#f97316";
        ctx.fillRect(backArmX - 6, backArmY - 14 + fl * 0.5, 12, 13);
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(backArmX - 3, backArmY - 9, 6, 8);
      }

      // 双腿（工装运动裤 + 锐利描边）
      ctx.strokeStyle = ink;
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(-5, -30);
      ctx.lineTo(backLegX, backLegY);
      ctx.moveTo(5, -30);
      ctx.lineTo(frontLegX, frontLegY);
      ctx.stroke();
      ctx.strokeStyle = "#242236";
      ctx.lineWidth = 9.5;
      ctx.stroke();

      // 复古高帮球鞋（深色描边 + 主色鞋面 + 米白鞋底）
      const drawShoe = (lx, ly) => {
        ctx.fillStyle = ink;
        ctx.fillRect(lx - 7, ly - 5, 16, 10);
        ctx.fillStyle = trimColor;
        ctx.fillRect(lx - 5, ly - 3, 12, 5);
        ctx.fillStyle = "#fff5dc";
        ctx.fillRect(lx - 5, ly + 2, 12, 2);
      };
      drawShoe(backLegX, backLegY);
      drawShoe(frontLegX + 1, frontLegY);

      // 街头夹克 / 卫衣躯干（硬边像素方肩 + 深色描边 + 高光色块）
      ctx.fillStyle = ink;
      ctx.fillRect(-17, -66, 34, 40);
      ctx.fillStyle = bodyColor;
      ctx.fillRect(-15, -64, 30, 36);
      // 左肩高光块（复古 2-tone 阶梯受光）
      ctx.fillStyle = "rgba(255, 245, 220, 0.16)";
      ctx.fillRect(-15, -64, 12, 16);
      // 夹克腰带与拉链高光条
      ctx.fillStyle = trimColor;
      ctx.fillRect(-15, -42, 30, 6);
      ctx.fillStyle = colors.accent;
      ctx.fillRect(2, -62, 4, 30);
      ctx.fillStyle = "#fff8e6";
      ctx.fillRect(3, -62, 2, 14);

      // 头部（硬描边 + 暖色街机肤色 + 下颌阴影）
      ctx.fillStyle = ink;
      ctx.fillRect(-14, -90, 28, 26);
      ctx.fillStyle = fighter.hitFlashTimer > 0 ? "#ffffff" : "#f7d4ae";
      ctx.fillRect(-12, -88, 24, 22);
      ctx.fillStyle = fighter.hitFlashTimer > 0 ? "#ffffff" : "#d99f77";
      ctx.fillRect(-12, -72, 10, 6);

      // 四角色专属古早街机发型 / 头饰（一眼区分四位斗士！）
      if (charId === "flame_thunder") {
        // 赤焰：KOF 经典烈焰刺猬头 + 锐利金瞳
        ctx.fillStyle = ink;
        ctx.fillRect(-15, -96, 30, 12);
        ctx.fillStyle = "#c9382b";
        ctx.fillRect(-13, -94, 26, 9);
        ctx.fillStyle = "#f2be49";
        ctx.fillRect(-7, -97, 8, 5);
        ctx.fillRect(3, -95, 7, 4);
        ctx.fillStyle = ink;
        ctx.fillRect(2, -81, 10, 5);
        ctx.fillStyle = "#fff0a8";
        ctx.fillRect(4, -80, 6, 3);
      } else if (charId === "shadow_fang") {
        // 影牙：街头兜帽 + 面罩 + 玫瑰紫眼瞳
        ctx.fillStyle = ink;
        ctx.fillRect(-16, -93, 32, 28);
        ctx.fillStyle = "#522570";
        ctx.fillRect(-14, -91, 28, 24);
        ctx.fillStyle = "#160d1f";
        ctx.fillRect(-6, -86, 18, 16);
        ctx.fillStyle = "#d8a484";
        ctx.fillRect(-2, -83, 14, 7);
        ctx.fillStyle = "#fff7e8";
        ctx.fillRect(4, -81, 6, 3);
        ctx.fillStyle = "#f0a6d4";
        ctx.fillRect(2, -74, 10, 3);
      } else if (charId === "iron_titan") {
        // 磐岳：重装平头绿莫西干 + 黄铜墨镜 + 山羊胡
        ctx.fillStyle = ink;
        ctx.fillRect(-14, -96, 28, 11);
        ctx.fillStyle = "#4aa353";
        ctx.fillRect(-10, -94, 20, 6);
        ctx.fillStyle = ink;
        ctx.fillRect(1, -82, 13, 6);
        ctx.fillStyle = "#f2be49";
        ctx.fillRect(3, -81, 9, 4);
        ctx.fillStyle = "#fff0a8";
        ctx.fillRect(4, -81, 4, 2);
        ctx.fillStyle = ink;
        ctx.fillRect(3, -71, 8, 5);
      } else {
        // 苍岚：反戴复古棒球帽 + 霓虹青墨镜
        ctx.fillStyle = ink;
        ctx.fillRect(-20, -93, 34, 12);
        ctx.fillStyle = colors.headband;
        ctx.fillRect(-12, -91, 24, 8);
        ctx.fillStyle = "#cceef0";
        ctx.fillRect(-8, -90, 14, 3);
        ctx.fillStyle = "#f2c155";
        ctx.fillRect(-19, -86, 9, 3);
        ctx.fillStyle = ink;
        ctx.fillRect(1, -81, 13, 6);
        ctx.fillStyle = colors.accent;
        ctx.fillRect(3, -80, 9, 4);
        ctx.fillStyle = "#fff8e6";
        ctx.fillRect(4, -80, 4, 2);
      }

      // 前手臂（深色描边 + 夹克袖）
      ctx.strokeStyle = ink;
      ctx.lineWidth = 12.5;
      ctx.beginPath();
      ctx.moveTo(6, -55);
      ctx.lineTo(frontArmX, frontArmY);
      ctx.stroke();
      ctx.strokeStyle = bodyColor;
      ctx.lineWidth = 8;
      ctx.stroke();

      // 武器绘制（复古描边球棒 / 拳套 / 双刃 / 重装铁拳，随 weaponAngle 真实挥动）
      ctx.save();
      ctx.translate(frontArmX, frontArmY);
      ctx.rotate(weaponAngle);
      if (fighter.config.weapon === "bat") {
        const len = isAttacking ? 36 : 24;
        ctx.fillStyle = ink;
        ctx.fillRect(-4, -5, len + 6, 10);
        ctx.fillStyle = colors.accent;
        ctx.fillRect(-2, -3, len + 2, 6);
        ctx.fillStyle = "#fff8e6";
        ctx.fillRect(4, -2, len - 6, 2);
      } else if (fighter.config.weapon === "glove" || fighter.config.weapon === "gauntlet") {
        const rad = isAttacking ? 12 : 8.5;
        ctx.fillStyle = trimColor;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(5, 0, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = colors.accent;
        ctx.fillRect(4, -rad * 0.55, rad * 0.7, rad * 0.45);
      } else {
        ctx.fillStyle = colors.accent;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(24, 0);
        ctx.lineTo(3, -7);
        ctx.lineTo(3, 7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      // 磐岳爆体模式（5 秒）：全程手持巨型金绿大剑（常态待机/移动/普攻/跨 Y 巨斩均清晰可见）
      const holdingBurstGreatsword = fighter.burstModeTimer > 0;
      if (holdingBurstGreatsword) {
        const isBurstCleaving = fighter.state === "skill2" && fighter.skill2BurstActive;
        const swordScale = isBurstCleaving ? 1.24 : 1.0;
        const shimmer = 0.88 + Math.sin(fighter.animTime * 22) * 0.12;
        ctx.save();
        ctx.scale(swordScale, swordScale);

        // 劈斩期间的金绿大剑光尾
        if (isBurstCleaving && fighter.stateTimer >= 0.06 && fighter.stateTimer <= 0.28) {
          ctx.fillStyle = "rgba(250, 204, 21, 0.36)";
          ctx.beginPath();
          ctx.moveTo(8, -22);
          ctx.lineTo(108, -24);
          ctx.lineTo(124, 0);
          ctx.lineTo(108, 22);
          ctx.lineTo(8, 18);
          ctx.closePath();
          ctx.fill();
        }

        // 像素大剑深色外轮廓（剑柄 + 展翼金护手 + 宽阔双刃大剑）
        ctx.fillStyle = ink;
        ctx.fillRect(-18, -4, 20, 8);
        ctx.fillRect(-2, -17, 10, 34);
        ctx.beginPath();
        ctx.moveTo(7, -11);
        ctx.lineTo(94, -9);
        ctx.lineTo(116, 0);
        ctx.lineTo(94, 9);
        ctx.lineTo(7, 11);
        ctx.closePath();
        ctx.fill();

        // 剑柄与翡翠金饰剑首
        ctx.fillStyle = "#166534";
        ctx.fillRect(-14, -2, 12, 4);
        ctx.fillStyle = "#facc15";
        ctx.fillRect(-18, -4, 5, 8);

        // 耀金护手
        ctx.fillStyle = "#facc15";
        ctx.fillRect(0, -15, 6, 30);
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(2, -13, 2, 26);

        // 宽阔金绿双刃大剑身
        ctx.fillStyle = "#fef08a";
        ctx.beginPath();
        ctx.moveTo(8, -9);
        ctx.lineTo(92, -7);
        ctx.lineTo(112, 0);
        ctx.lineTo(92, 7);
        ctx.lineTo(8, 9);
        ctx.closePath();
        ctx.fill();

        // 翡翠能量剑脊核心
        ctx.globalAlpha = shimmer;
        ctx.fillStyle = "#4ade80";
        ctx.beginPath();
        ctx.moveTo(10, -4);
        ctx.lineTo(88, -3);
        ctx.lineTo(102, 0);
        ctx.lineTo(88, 3);
        ctx.lineTo(10, 4);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(14, -1, 74, 2);
        ctx.restore();
      }

      // 磐岳常态二技能：手中幻化出巨型翠绿耀金像素大刀（聚形 -> 突进挥斩 -> 消散）
      if (
        !holdingBurstGreatsword &&
        fighter.state === "skill2" &&
        fighter.config.skill2 &&
        fighter.config.skill2.type === "greatblade_dash"
      ) {
        const gSpec = fighter.config.skill2;
        const gt = fighter.stateTimer;
        const dur = gSpec.duration || 0.56;
        const fadeIn = Math.min(1, gt / Math.max(0.01, gSpec.dashStart));
        const fadeOut = gt > dur - 0.12 ? Math.max(0, (dur - gt) / 0.12) : 1;
        const bladeAlpha = Math.max(0, Math.min(1, fadeIn * fadeOut));
        const lenScale = gt < gSpec.dashStart ? 0.35 + 0.65 * fadeIn : gt >= gSpec.hit2Start && gt <= gSpec.hit2End ? 1.1 : 1.0;

        ctx.save();
        ctx.globalAlpha = bladeAlpha;
        ctx.scale(lenScale, 1);

        // 突进/劈斩期间的半透能量刀光残影尾迹
        if (gt >= gSpec.hit1Start && gt <= gSpec.hit2End + 0.04) {
          ctx.fillStyle = "rgba(74, 222, 128, 0.34)";
          ctx.beginPath();
          ctx.moveTo(8, -22);
          ctx.lineTo(116, -28);
          ctx.lineTo(126, -6);
          ctx.lineTo(10, 4);
          ctx.closePath();
          ctx.fill();
        }

        // 像素大刀深色硬轮廓（刀柄 + 护手 + 宽刃大刀身）
        ctx.fillStyle = ink;
        ctx.fillRect(-20, -5, 22, 10);
        ctx.fillRect(-3, -17, 11, 34);
        ctx.beginPath();
        ctx.moveTo(6, -11);
        ctx.lineTo(96, -15);
        ctx.lineTo(124, -4);
        ctx.lineTo(106, 15);
        ctx.lineTo(6, 11);
        ctx.closePath();
        ctx.fill();

        // 刀柄与金环刀首
        ctx.fillStyle = "#1f2937";
        ctx.fillRect(-16, -3, 14, 6);
        ctx.fillStyle = "#facc15";
        ctx.fillRect(-20, -4, 5, 8);

        // 宽大像素护手
        ctx.fillStyle = "#166534";
        ctx.fillRect(-1, -15, 7, 30);
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(1, -13, 3, 26);

        // 宽阔翠绿能量刀身（经典大刀宽背弧刃造型）
        ctx.fillStyle = "#15803d";
        ctx.beginPath();
        ctx.moveTo(8, -9);
        ctx.lineTo(94, -12);
        ctx.lineTo(119, -4);
        ctx.lineTo(104, 12);
        ctx.lineTo(8, 9);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#4ade80";
        ctx.beginPath();
        ctx.moveTo(10, -4);
        ctx.lineTo(96, -7);
        ctx.lineTo(116, -2);
        ctx.lineTo(102, 10);
        ctx.lineTo(10, 7);
        ctx.closePath();
        ctx.fill();

        // 耀金亮白锋利刃口 + 刀身能量符文像素块
        ctx.fillStyle = "#fef08a";
        ctx.beginPath();
        ctx.moveTo(12, 4);
        ctx.lineTo(101, 6);
        ctx.lineTo(116, -2);
        ctx.lineTo(103, 10);
        ctx.lineTo(12, 8);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#fffbeb";
        ctx.fillRect(18, -6, 12, 3);
        ctx.fillRect(42, -7, 14, 3);
        ctx.fillRect(68, -8, 16, 3);

        // 幻化能量溢出像素火花
        const sparkOff = Math.sin(fighter.animTime * 28) * 3;
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(30, -19 + sparkOff, 4, 4);
        ctx.fillRect(76, 14 - sparkOff, 4, 4);
        ctx.fillStyle = "#86efac";
        ctx.fillRect(98, -18 - sparkOff, 5, 5);
        ctx.restore();
      }
      // 技能前摇武器/拳头蓄力亮点（十字像素星芒）
      if (isWindupGlint) {
        ctx.fillStyle = "#fff8e6";
        ctx.fillRect(2, -2, 14, 4);
        ctx.fillRect(7, -7, 4, 14);
      }
      // 燃焰强化态：前拳套熊熊燃烧像素烈焰！
      if (fighter.flameBuffTimer > 0) {
        const f1 = Math.sin(fighter.animTime * 32) * 3.5;
        const f2 = Math.cos(fighter.animTime * 26) * 3;
        ctx.fillStyle = "rgba(239, 68, 68, 0.88)";
        ctx.fillRect(-5, -15 - f1, 22, 24);
        ctx.fillStyle = "#f97316";
        ctx.fillRect(-2, -18 + f2, 18, 22);
        ctx.fillStyle = "#facc15";
        ctx.fillRect(2, -12 - f2, 12, 14);
        ctx.fillStyle = "#fff8e6";
        ctx.fillRect(5, -7, 6, 8);
      }
      ctx.restore();

      // 燃焰强化态：角色全身跳动火焰气焰（肩背与躯干周身冒火）
      if (fighter.flameBuffTimer > 0) {
        for (let i = 0; i < 6; i++) {
          const phase = fighter.animTime * 22 + i * 1.3;
          const fx = -16 + i * 6.4 + Math.sin(phase) * 2;
          const fy = -64 - Math.abs(Math.sin(phase)) * 18 - (i % 2) * 8;
          const fh = 12 + Math.abs(Math.cos(phase)) * 12;
          ctx.fillStyle = i % 2 === 0 ? "rgba(239, 68, 68, 0.82)" : "rgba(249, 115, 22, 0.88)";
          ctx.fillRect(Math.round(fx), Math.round(fy), 6, Math.round(fh));
          ctx.fillStyle = "#fef08a";
          ctx.fillRect(Math.round(fx + 1), Math.round(fy + 4), 4, Math.round(fh * 0.45));
        }
      }

      // 磐岳爆体模式（5 秒）：全身冒出耀眼金绿色光焰与上升能量光柱
      if (fighter.burstModeTimer > 0) {
        const bpulse = 0.72 + Math.sin(fighter.animTime * 18) * 0.24;
        ctx.save();
        // 周身金绿双层能量光环
        ctx.strokeStyle = `rgba(250, 204, 21, ${(0.88 * bpulse).toFixed(2)})`;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.ellipse(0, -46, 36, 52, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = `rgba(74, 222, 128, ${(0.82 * bpulse).toFixed(2)})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(0, -46, 43, 58, 0, 0, Math.PI * 2);
        ctx.stroke();
        // 全身升腾的金绿色像素光条
        for (let i = 0; i < 8; i++) {
          const phase = fighter.animTime * 20 + i * 1.15;
          const gx = -24 + i * 6.8 + Math.sin(phase) * 2;
          const gy = -24 - ((phase * 18) % 68);
          const gh = 14 + Math.abs(Math.cos(phase)) * 14;
          ctx.fillStyle = i % 2 === 0 ? "rgba(74, 222, 128, 0.85)" : "rgba(250, 204, 21, 0.88)";
          ctx.fillRect(Math.round(gx), Math.round(gy), 5, Math.round(gh));
          ctx.fillStyle = "#fef08a";
          ctx.fillRect(Math.round(gx + 1), Math.round(gy + 3), 3, Math.round(gh * 0.45));
        }
        ctx.restore();
      }

      // 磐岳一技能：原地招架防御期间前方展开光盾（前 0.2s 完美防反窗口耀金闪光，之后翠绿常态护盾）
      if (
        fighter.state === "skill1" &&
        fighter.config.skill1 &&
        fighter.config.skill1.type === "counter_stance" &&
        !fighter.counterTriggered
      ) {
        const inPerfect = fighter.stateTimer <= (fighter.config.skill1.perfectParryWindow || 0.2);
        const pulse = inPerfect ? 0.96 : 0.72 + Math.sin(fighter.animTime * 18) * 0.22;
        ctx.save();
        ctx.globalAlpha = pulse;
        ctx.fillStyle = "#160d1f";
        ctx.fillRect(19, -90, inPerfect ? 16 : 14, 84);
        ctx.fillStyle = inPerfect ? "rgba(254, 240, 138, 0.94)" : "rgba(74, 222, 128, 0.76)";
        ctx.fillRect(21, -88, inPerfect ? 12 : 10, 80);
        ctx.fillStyle = inPerfect ? "#ffffff" : "#fef08a";
        ctx.fillRect(24, -84, 4, 72);
        ctx.fillRect(18, -56, 18, 4);
        ctx.fillRect(18, -36, 18, 4);
        ctx.restore();
      }
      }

      // 护盾药剂：复古像素金色六角能量护盾（旋转护甲光片 + 霸体角标）
      if (fighter.superArmorTimer > 0) {
        const sp = 0.78 + Math.sin(fighter.animTime * 16) * 0.2;
        ctx.save();
        ctx.globalAlpha = sp;
        ctx.strokeStyle = "#160d1f";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(0, -45, 36, 50, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.strokeStyle = "#fef08a";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, -45, 31, 44, 0, fighter.animTime * 5, fighter.animTime * 5 + Math.PI * 1.4);
        ctx.stroke();
        // 环绕旋转的 4 枚像素金盾节点
        for (let i = 0; i < 4; i++) {
          const ang = fighter.animTime * 4.5 + (i * Math.PI) / 2;
          const sx = Math.round(Math.cos(ang) * 36);
          const sy = Math.round(-45 + Math.sin(ang) * 48);
          ctx.fillStyle = "#160d1f";
          ctx.fillRect(sx - 4, sy - 4, 8, 8);
          ctx.fillStyle = "#fef08a";
          ctx.fillRect(sx - 2, sy - 2, 4, 4);
        }
        ctx.restore();
      }

      // 震荡气罐 2.5s 加速：脚底与身后拉出青白疾风像素流线
      if (fighter.speedBoostTimer > 0) {
        ctx.save();
        for (let i = 0; i < 4; i++) {
          const phase = (fighter.animTime * 28 + i * 7) % 28;
          const ly = -16 - i * 16;
          const len = 18 + (i % 2) * 14;
          ctx.fillStyle = i % 2 === 0 ? "rgba(56, 189, 248, 0.82)" : "rgba(224, 242, 254, 0.88)";
          ctx.fillRect(Math.round(-22 - phase * 0.9 - len), ly, len, 3);
        }
        ctx.restore();
      }

      // 一技能位移结束后 1 秒强化阶段：在人物身前补绘与强化二技能同款的像素金青旋涡前半圈与星芒
      if (showWindSwirl) {
        ctx.save();
        ctx.scale(f, 1); // 恢复世界 X 方向与背后层严格无缝衔接
        this._drawWindSwirlAura(ctx, fighter, "front");
        ctx.restore();
      }

      // 技能能量光晕（已有高清像素技能图集的角色跳过普通单色圆环，保持画面干净）
      const hasHdSkillSheet = !!(this.spriteSheets && this.spriteSheets[`${fighter.config.id}_skill1`] && this.spriteSheets[`${fighter.config.id}_skill1`].loaded);
      if (!hasHdSkillSheet && (fighter.state === "skill1" || fighter.state === "skill2" || fighter.state === "ultimate")) {
        ctx.strokeStyle = colors.primary;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, -46, 36 + Math.sin(fighter.animTime * 30) * 5, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();

      // 头顶复古像素标牌（P1 / P2，硬阴影）
      ctx.save();
      ctx.font = '900 12px "Consolas", "Courier New", monospace';
      ctx.textAlign = "center";
      ctx.fillStyle = "#120918";
      ctx.fillText(fighter.slot.toUpperCase(), Math.round(screenX) + 2, Math.round(screenY - 100) + 2);
      ctx.fillStyle = fighter.slot === "p1" ? "#8be3f5" : "#ffd27d";
      ctx.fillText(fighter.slot.toUpperCase(), Math.round(screenX), Math.round(screenY - 100));

      // 1 秒内高亮普攻突斩 & 联动二技能头顶像素提示条
      if (fighter.skill1EnhanceTimer > 0) {
        const ratio = Math.max(0, Math.min(1, fighter.skill1EnhanceTimer / (fighter.skill1EnhanceMax || 1.0)));
        const bx = Math.round(screenX);
        const by = Math.round(screenY - 122);
        const barW = 76;
        const blinkOn = Math.floor(fighter.animTime * 16) % 2 === 0;

        // 像素底板与金青描边
        ctx.fillStyle = "#120918";
        ctx.fillRect(bx - barW * 0.5 - 3, by - 14, barW + 6, 22);
        ctx.strokeStyle = blinkOn ? "#ffe99e" : "#5cc4d6";
        ctx.lineWidth = 2;
        ctx.strokeRect(bx - barW * 0.5 - 2, by - 13, barW + 4, 20);

        // 提示文字：普攻突斩!
        ctx.font = '900 11px "Consolas", "Courier New", "Microsoft YaHei", monospace';
        ctx.fillStyle = blinkOn ? "#ffe99e" : "#bae6fd";
        ctx.fillText("普攻·突斩!", bx, by - 2);

        // 1 秒实时倒计时条
        ctx.fillStyle = "#291b38";
        ctx.fillRect(bx - barW * 0.5 + 1, by + 2, barW - 2, 4);
        ctx.fillStyle = blinkOn ? "#ffe99e" : "#38bdf8";
        ctx.fillRect(bx - barW * 0.5 + 1, by + 2, Math.round((barW - 2) * ratio), 4);
      }

      // 5 秒燃焰强化头顶像素进度条（赤焰）
      if (fighter.flameBuffTimer > 0) {
        const ratio = Math.max(0, Math.min(1, fighter.flameBuffTimer / (fighter.flameBuffMax || 5.0)));
        const bx = Math.round(screenX);
        const by = Math.round(screenY - 122);
        const barW = 78;
        const blinkOn = Math.floor(fighter.animTime * 14) % 2 === 0;

        ctx.fillStyle = "#120918";
        ctx.fillRect(bx - barW * 0.5 - 3, by - 14, barW + 6, 22);
        ctx.strokeStyle = blinkOn ? "#fef08a" : "#f97316";
        ctx.lineWidth = 2;
        ctx.strokeRect(bx - barW * 0.5 - 2, by - 13, barW + 4, 20);

        ctx.font = '900 11px "Consolas", "Courier New", "Microsoft YaHei", monospace';
        ctx.fillStyle = blinkOn ? "#fef08a" : "#fb923c";
        ctx.fillText(`燃焰 ${fighter.flameBuffTimer.toFixed(1)}s`, bx, by - 2);

        ctx.fillStyle = "#2b1218";
        ctx.fillRect(bx - barW * 0.5 + 1, by + 2, barW - 2, 4);
        ctx.fillStyle = blinkOn ? "#facc15" : "#ef4444";
        ctx.fillRect(bx - barW * 0.5 + 1, by + 2, Math.round((barW - 2) * ratio), 4);
      }

      // 影牙专属：可触发普攻瞬移背后斩击头顶像素提示条
      if (fighter.shadowMarkTimer > 0) {
        const ratio = Math.max(0, Math.min(1, fighter.shadowMarkTimer / (fighter.shadowMarkMax || 1.8)));
        const bx = Math.round(screenX);
        const by = Math.round(screenY - 122);
        const barW = 80;
        const blinkOn = Math.floor(fighter.animTime * 16) % 2 === 0;

        ctx.fillStyle = "#120918";
        ctx.fillRect(bx - barW * 0.5 - 3, by - 14, barW + 6, 22);
        ctx.strokeStyle = blinkOn ? "#f3e8ff" : "#c084fc";
        ctx.lineWidth = 2;
        ctx.strokeRect(bx - barW * 0.5 - 2, by - 13, barW + 4, 20);

        ctx.font = '900 11px "Consolas", "Courier New", "Microsoft YaHei", monospace';
        ctx.fillStyle = blinkOn ? "#f3e8ff" : "#d8b4fe";
        ctx.fillText("普攻·背斩!", bx, by - 2);

        ctx.fillStyle = "#241338";
        ctx.fillRect(bx - barW * 0.5 + 1, by + 2, barW - 2, 4);
        ctx.fillStyle = blinkOn ? "#f3e8ff" : "#a855f7";
        ctx.fillRect(bx - barW * 0.5 + 1, by + 2, Math.round((barW - 2) * ratio), 4);
      }

      // 磐岳一技能：原地 1 秒招架防御头顶像素倒计时条（前 0.2s 耀金提示「完美招架」）
      if (
        fighter.state === "skill1" &&
        fighter.config.skill1 &&
        fighter.config.skill1.type === "counter_stance" &&
        !fighter.counterTriggered
      ) {
        const dur = fighter.config.skill1.duration || 1.0;
        const inPerfect = fighter.stateTimer <= (fighter.config.skill1.perfectParryWindow || 0.2);
        const rem = Math.max(0, dur - fighter.stateTimer);
        const ratio = Math.max(0, Math.min(1, rem / dur));
        const bx = Math.round(screenX);
        const by = Math.round(screenY - 122);
        const barW = 86;

        ctx.fillStyle = "#120918";
        ctx.fillRect(bx - barW * 0.5 - 3, by - 14, barW + 6, 22);
        ctx.strokeStyle = inPerfect ? "#fef08a" : "#4ade80";
        ctx.lineWidth = 2;
        ctx.strokeRect(bx - barW * 0.5 - 2, by - 13, barW + 4, 20);

        ctx.font = '900 11px "Consolas", "Courier New", "Microsoft YaHei", monospace';
        ctx.fillStyle = inPerfect ? "#fef08a" : "#86efac";
        ctx.fillText(inPerfect ? `完美 ${rem.toFixed(1)}s` : `招架 ${rem.toFixed(1)}s`, bx, by - 2);

        ctx.fillStyle = "#14291d";
        ctx.fillRect(bx - barW * 0.5 + 1, by + 2, barW - 2, 4);
        ctx.fillStyle = inPerfect ? "#facc15" : "#4ade80";
        ctx.fillRect(bx - barW * 0.5 + 1, by + 2, Math.round((barW - 2) * ratio), 4);
      }

      // 磐岳爆体真身模式（5 秒）：头顶金绿像素倒计时与跨 Y 轴斩击剩余次数条
      if (fighter.burstModeTimer > 0) {
        const ratio = Math.max(0, Math.min(1, fighter.burstModeTimer / (fighter.burstModeMax || 5.0)));
        const bx = Math.round(screenX);
        const by = Math.round(screenY - 122);
        const barW = 94;
        const blinkOn = Math.floor(fighter.animTime * 14) % 2 === 0;

        ctx.fillStyle = "#120918";
        ctx.fillRect(bx - barW * 0.5 - 3, by - 14, barW + 6, 22);
        ctx.strokeStyle = blinkOn ? "#fef08a" : "#4ade80";
        ctx.lineWidth = 2;
        ctx.strokeRect(bx - barW * 0.5 - 2, by - 13, barW + 4, 20);

        ctx.font = '900 11px "Consolas", "Courier New", "Microsoft YaHei", monospace';
        ctx.fillStyle = blinkOn ? "#fef08a" : "#86efac";
        const ch = fighter.burstSkill2Charges || 0;
        ctx.fillText(`爆体 ${fighter.burstModeTimer.toFixed(1)}s ×${ch}`, bx, by - 2);

        ctx.fillStyle = "#14291d";
        ctx.fillRect(bx - barW * 0.5 + 1, by + 2, barW - 2, 4);
        ctx.fillStyle = blinkOn ? "#facc15" : "#4ade80";
        ctx.fillRect(bx - barW * 0.5 + 1, by + 2, Math.round((barW - 2) * ratio), 4);
      }

      // 被影牙挂上影标的对手身上：绘制旋转紫色像素菱形「影标」准星
      if (fighter.markedByShadowTimer > 0) {
        const mx = Math.round(screenX);
        const my = Math.round(screenY - 52);
        const rot = this.envTime * 5.5;
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(rot);
        ctx.strokeStyle = "#c084fc";
        ctx.lineWidth = 3;
        ctx.strokeRect(-16, -16, 32, 32);
        ctx.strokeStyle = "#f3e8ff";
        ctx.lineWidth = 2;
        ctx.strokeRect(-10, -10, 20, 20);
        ctx.fillStyle = "#e879f9";
        ctx.fillRect(-3, -22, 6, 8);
        ctx.fillRect(-3, 14, 6, 8);
        ctx.fillRect(-22, -3, 8, 6);
        ctx.fillRect(14, -3, 8, 6);
        ctx.restore();
      }
      ctx.restore();

      // 调试判定框层（按 H 开启：绿=受击框、红=攻击判定框）
      if (showHitboxes) {
        this._drawDebugBox(ctx, fighter.getHurtbox(), "rgba(34, 197, 94, 0.85)", "rgba(34, 197, 94, 0.16)");
        const activeHit = fighter.getDebugActiveHitbox();
        if (activeHit) {
          this._drawDebugBox(ctx, activeHit, "rgba(239, 68, 68, 0.95)", "rgba(239, 68, 68, 0.28)");
        }
      }
    }

    _drawProjectile(ctx, proj, showHitboxes) {
      const sx = proj.x;
      const sy = proj.y - proj.z - 42;

      // 地面阴影（大招巨型旋风与强化气旋同步加大地面投影）
      ctx.save();
      const shadowRx = proj.spec.style === "ult_tornado" ? 68 : proj.spec.style === "tornado_fast" ? 40 : 26;
      const shadowRy = proj.spec.style === "ult_tornado" ? 20 : proj.spec.style === "tornado_fast" ? 12 : 9;
      ctx.fillStyle = proj.spec.style === "ult_tornado" ? "rgba(18, 12, 32, 0.45)" : "rgba(0, 0, 0, 0.35)";
      ctx.beginPath();
      ctx.ellipse(proj.x, proj.y + 2, shadowRx, shadowRy, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(sx, sy);

      if (proj.spec.style === "fireball") {
        // 爆燃火弹渲染
        const grad = ctx.createRadialGradient(0, 0, 6, 0, 0, 36);
        grad.addColorStop(0, "#ffffff");
        grad.addColorStop(0.35, proj.spec.accentColor);
        grad.addColorStop(0.75, proj.spec.color);
        grad.addColorStop(1, "rgba(239, 68, 68, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, 38, 0, Math.PI * 2);
        ctx.fill();
      } else if (proj.spec.style === "hounds") {
        // 宠物·机械猎犬小队高速冲锋渲染（3 只复古像素重装机械猎犬 + 喷射尾焰）
        ctx.scale(proj.facing, 1);
        const ink = "#160d1f";
        const offsets = [
          { dx: 22, dy: 0, scale: 1.08 },
          { dx: -18, dy: -18, scale: 0.94 },
          { dx: -14, dy: 18, scale: 0.96 },
        ];
        for (let i = 0; i < offsets.length; i++) {
          const o = offsets[i];
          const runPhase = proj.age * 32 + i * 2.1;
          const bounce = Math.sin(runPhase) * 4;
          const legSwing = Math.sin(runPhase) * 7;
          ctx.save();
          ctx.translate(o.dx, o.dy + bounce);
          ctx.scale(o.scale, o.scale);

          // 喷射推进尾焰 + 金色速度线
          ctx.fillStyle = "rgba(251, 146, 60, 0.72)";
          ctx.fillRect(-46 - (i % 2) * 8, -2, 26, 8);
          ctx.fillStyle = "#fef08a";
          ctx.fillRect(-38, 0, 18, 4);
          ctx.fillStyle = "rgba(254, 240, 138, 0.65)";
          ctx.fillRect(-56, -8, 22, 2);
          ctx.fillRect(-52, 10, 20, 2);

          // 机械奔跑四肢（深色描边）
          ctx.fillStyle = ink;
          ctx.fillRect(-16 + legSwing, 8, 8, 12);
          ctx.fillRect(8 - legSwing, 8, 8, 12);
          ctx.fillStyle = "#94a3b8";
          ctx.fillRect(-14 + legSwing, 10, 4, 8);
          ctx.fillRect(10 - legSwing, 10, 4, 8);

          // 重装猎犬像素躯干（深边 + 橙钢护甲 + 发光核心）
          ctx.fillStyle = ink;
          ctx.fillRect(-22, -9, 38, 20);
          ctx.fillStyle = "#334155";
          ctx.fillRect(-20, -7, 34, 16);
          ctx.fillStyle = "#f97316";
          ctx.fillRect(-16, -7, 24, 9);
          ctx.fillStyle = "#fef08a";
          ctx.fillRect(-10, -5, 10, 3);

          // 机械犬头 + 尖耳 + 绯红电子目镜 + 金属獠牙
          ctx.fillStyle = ink;
          ctx.fillRect(10, -14, 20, 18);
          ctx.fillRect(12, -20, 6, 8);
          ctx.fillStyle = "#ea580c";
          ctx.fillRect(12, -12, 16, 14);
          ctx.fillStyle = "#cbd5e1";
          ctx.fillRect(14, -18, 3, 6);
          ctx.fillStyle = "#fef08a";
          ctx.fillRect(20, -9, 7, 4);
          ctx.fillStyle = "#ef4444";
          ctx.fillRect(23, -8, 4, 2);
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(24, 1, 4, 4);
          ctx.restore();
        }
      } else if (proj.spec.style === "shadow_blade") {
        // 影牙一技能：高速紫电追魂影刃（带尖锐刀身、暗紫残影尾焰与像素描边）
        ctx.scale(proj.facing, 1);
        // 紫色疾速尾流
        ctx.fillStyle = "rgba(168, 85, 247, 0.45)";
        ctx.fillRect(-58, -7, 46, 14);
        ctx.fillStyle = "rgba(243, 232, 255, 0.72)";
        ctx.fillRect(-44, -3, 36, 6);
        // 暗影飞刃主体
        ctx.fillStyle = "#160d1f";
        ctx.beginPath();
        ctx.moveTo(34, 0);
        ctx.lineTo(-10, -14);
        ctx.lineTo(-22, 0);
        ctx.lineTo(-10, 14);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = proj.spec.color;
        ctx.beginPath();
        ctx.moveTo(29, 0);
        ctx.lineTo(-8, -10);
        ctx.lineTo(-17, 0);
        ctx.lineTo(-8, 10);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = proj.spec.accentColor;
        ctx.fillRect(-10, -3, 32, 6);
      } else if (proj.spec.style === "neon_disc") {
        // 街头霓虹光环飞盘渲染
        ctx.rotate(proj.age * 20 * proj.facing);
        ctx.shadowColor = proj.spec.color;
        ctx.shadowBlur = 14;
        ctx.strokeStyle = proj.spec.color;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, 18, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = proj.spec.accentColor;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, 11, 0, Math.PI * 1.4);
        ctx.stroke();
        ctx.fillStyle = "#f8fafc";
        ctx.beginPath();
        ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (proj.spec.style === "ult_tornado") {
        // 苍岚终极技：巨型金青龙卷风（优先渲染 6 帧高清像素巨型龙卷风，未加载时回退矢量风暴）
        const ultSheet = this.spriteSheets && this.spriteSheets.wind_blade_ult;
        if (ultSheet && ultSheet.loaded) {
          const age = proj.age || 0;
          let tf;
          if (age < 0.06) tf = { row: 2, col: 2 };
          else if (age < 0.12) tf = { row: 2, col: 3 };
          else if (age < 0.18) tf = { row: 2, col: 4 };
          else if (age < 0.24) tf = { row: 2, col: 5 };
          else {
            const loop = [
              { row: 2, col: 5 },
              { row: 3, col: 0 },
              { row: 3, col: 1 },
            ];
            tf = loop[Math.floor((age - 0.24) * 14) % loop.length];
          }
          // 锚定到地面 (y = +44) 并放大至极具压迫感的巨型旋风
          const sc = 1.18;
          ctx.translate(0, 44);
          ctx.scale(proj.facing * sc, sc);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(
            ultSheet.img,
            tf.col * ultSheet.cellW,
            tf.row * ultSheet.cellH,
            ultSheet.cellW,
            ultSheet.cellH,
            -ultSheet.centerX,
            -ultSheet.footY,
            ultSheet.cellW,
            ultSheet.cellH
          );
        } else {
          for (let i = 0; i < 6; i++) {
            const offsetY = 38 - i * 26;
            const radiusX = 28 + i * 13 + Math.sin((proj.age || 0) * 34 + i) * 7;
            ctx.strokeStyle = i % 2 === 0 ? "#ffe99e" : "#38bdf8";
            ctx.lineWidth = 6;
            ctx.beginPath();
            ctx.ellipse(0, offsetY, radiusX, 13, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      } else if (proj.spec.style === "tornado_fast") {
        // 苍岚一技能联动强化版：极速金青气旋（优先渲染 5 帧高清金青旋风像素精灵）
        const s2eSheet = this.spriteSheets && this.spriteSheets.wind_blade_skill2_enh;
        if (s2eSheet && s2eSheet.loaded) {
          const age = proj.age || 0;
          let tf;
          if (age < 0.06) tf = { row: 0, col: 4 };
          else if (age < 0.12) tf = { row: 0, col: 5 };
          else {
            const loop = [
              { row: 1, col: 0 },
              { row: 1, col: 1 },
              { row: 1, col: 2 },
            ];
            tf = loop[Math.floor((age - 0.12) * 14) % loop.length];
          }
          const sc = 0.84;
          ctx.translate(0, 44);
          ctx.scale(proj.facing * sc, sc);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(
            s2eSheet.img,
            tf.col * s2eSheet.cellW,
            tf.row * s2eSheet.cellH,
            s2eSheet.cellW,
            s2eSheet.cellH,
            -s2eSheet.centerX,
            -s2eSheet.footY,
            s2eSheet.cellW,
            s2eSheet.cellH
          );
        } else {
          const dir = proj.facing;
          ctx.strokeStyle = "rgba(255, 233, 158, 0.78)";
          ctx.lineWidth = 3;
          for (let s = 0; s < 5; s++) {
            const ly = -30 + s * 14 + Math.sin(proj.age * 42 + s) * 3;
            const tailLen = 38 + (s % 2) * 26;
            ctx.beginPath();
            ctx.moveTo(-dir * 12, ly);
            ctx.lineTo(-dir * (12 + tailLen), ly);
            ctx.stroke();
          }
          ctx.fillStyle = "rgba(186, 230, 253, 0.44)";
          ctx.beginPath();
          ctx.moveTo(-34, -38);
          ctx.lineTo(34, -38);
          ctx.lineTo(13, 36);
          ctx.lineTo(-13, 36);
          ctx.closePath();
          ctx.fill();
          for (let i = 0; i < 5; i++) {
            const offsetY = 30 - i * 16;
            const radiusX = 18 + i * 8 + Math.sin(proj.age * 46 + i * 1.4) * 5;
            ctx.strokeStyle = i % 2 === 0 ? "#ffe99e" : "#38bdf8";
            ctx.lineWidth = i % 2 === 0 ? 3.5 : 4.5;
            ctx.beginPath();
            ctx.ellipse(0, offsetY, radiusX, 9, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      } else {
        // 普通版风刃青色龙卷风（优先渲染高清青色像素旋风）
        const tBlue = this.spriteSheets && this.spriteSheets.wind_blade_tornado_blue;
        if (tBlue && tBlue.loaded && proj.spec.style === "tornado") {
          const age = proj.age || 0;
          const col = age < 0.08 ? 2 : 2 + (Math.floor(age * 11) % 2);
          const grow = Math.min(1, 0.72 + age * 2.8);
          const sc = (tBlue.drawScale || 0.65) * grow;
          ctx.translate(0, 44);
          ctx.scale(proj.facing * sc, sc);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(
            tBlue.img,
            col * tBlue.cellW,
            0,
            tBlue.cellW,
            tBlue.cellH,
            -tBlue.centerX,
            -tBlue.footY,
            tBlue.cellW,
            tBlue.cellH
          );
        } else {
          ctx.strokeStyle = proj.spec.color;
          ctx.lineWidth = 4;
          for (let i = 0; i < 4; i++) {
            const offsetY = 26 - i * 18;
            const radiusX = 14 + i * 7 + Math.sin(proj.age * 24 + i) * 4;
            ctx.beginPath();
            ctx.ellipse(0, offsetY, radiusX, 8, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.fillStyle = "rgba(224, 242, 254, 0.35)";
          ctx.beginPath();
          ctx.moveTo(-26, -32);
          ctx.lineTo(26, -32);
          ctx.lineTo(10, 34);
          ctx.lineTo(-10, 34);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();

      if (showHitboxes) {
        this._drawDebugBox(ctx, proj.getHitbox(), "rgba(249, 115, 22, 0.95)", "rgba(249, 115, 22, 0.24)");
      }
    }

    _drawDecoy(ctx, decoy) {
      const sx = decoy.x;
      const sy = decoy.y - decoy.z - 14;
      ctx.save();
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.beginPath();
      ctx.ellipse(decoy.x, decoy.y + 2, 18, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      // 街头竞技场脱身道具：黄黑警示铁桶/训练桩
      ctx.globalAlpha = Math.min(1, decoy.life * 2);
      ctx.translate(sx, sy);
      ctx.rotate(decoy.rot);
      ctx.fillStyle = "#f59e0b";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-14, -12, 28, 24, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(-13, -3, 26, 6);
      ctx.fillStyle = "#fef08a";
      ctx.fillRect(-10, -8, 20, 3);
      ctx.restore();
    }

    _drawRockPillar(ctx, pl) {
      const progress = 1 - pl.life / pl.maxLife;
      const pop = progress < 0.25 ? progress / 0.25 : 1;
      const alpha = Math.min(1, (pl.life / pl.maxLife) * 2.5);
      const h = 92 * pop;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pl.x, pl.y);

      // 地裂阴影
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.beginPath();
      ctx.ellipse(0, 2, 34, 11, 0, 0, Math.PI * 2);
      ctx.fill();

      // 破地碎岩柱（带翠绿能量发光裂纹）
      ctx.fillStyle = "#334155";
      ctx.strokeStyle = pl.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-26, 2);
      ctx.lineTo(-16, -h * 0.72);
      ctx.lineTo(0, -h);
      ctx.lineTo(18, -h * 0.68);
      ctx.lineTo(26, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 中央能量裂纹
      ctx.strokeStyle = "#fef08a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -h * 0.85);
      ctx.lineTo(-4, -h * 0.45);
      ctx.lineTo(3, -h * 0.15);
      ctx.stroke();
      ctx.restore();
    }

    _drawLightningBolts(ctx, bolts) {
      const ink = "#160d1f";
      for (const b of bolts) {
        const progress = 1 - b.life / b.maxLife;
        const alpha = Math.max(0, Math.min(1, (b.life / b.maxLife) * 1.6));
        ctx.save();
        ctx.globalAlpha = alpha;

        // 1. 地面高压焦痕与像素电磁场圆环
        ctx.fillStyle = "rgba(18, 9, 24, 0.62)";
        ctx.beginPath();
        ctx.ellipse(b.x, b.y + 3, 52, 16, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(b.x, b.y + 2, 44 + progress * 22, 13 + progress * 6, 0, 0, Math.PI * 2);
        ctx.stroke();

        // 2. 街头复古像素电磁雷塔（砸落插入地面 + 铜线圈 + 顶球放电）
        const dropOffset = progress < 0.16 ? (1 - progress / 0.16) * 120 : 0;
        const tx = Math.round(b.x);
        const ty = Math.round(b.y - dropOffset);
        ctx.fillStyle = ink;
        ctx.fillRect(tx - 15, ty - 6, 30, 10);
        ctx.fillRect(tx - 8, ty - 56, 16, 52);
        ctx.fillRect(tx - 13, ty - 48, 26, 8);
        ctx.fillRect(tx - 13, ty - 34, 26, 8);
        ctx.fillStyle = "#475569";
        ctx.fillRect(tx - 13, ty - 4, 26, 6);
        ctx.fillRect(tx - 6, ty - 54, 12, 48);
        ctx.fillStyle = "#f59e0b";
        ctx.fillRect(tx - 11, ty - 46, 22, 4);
        ctx.fillRect(tx - 11, ty - 32, 22, 4);
        // 顶部高压电容球
        ctx.fillStyle = ink;
        ctx.fillRect(tx - 11, ty - 72, 22, 18);
        ctx.fillStyle = "#38bdf8";
        ctx.fillRect(tx - 9, ty - 70, 18, 14);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(tx - 5, ty - 67, 8, 6);

        // 3. 三道主副像素天雷柱从高空轰击雷塔与周身
        const forks = [
          { dx: 0, width: 9, color: b.color },
          { dx: -24, width: 4.5, color: "#38bdf8" },
          { dx: 24, width: 4.5, color: "#38bdf8" },
        ];
        for (let fIdx = 0; fIdx < forks.length; fIdx++) {
          const fk = forks[fIdx];
          ctx.strokeStyle = fk.color;
          ctx.lineWidth = fk.width * alpha + 1.5;
          ctx.lineCap = "square";
          ctx.beginPath();
          ctx.moveTo(b.x + fk.dx * 1.4, b.y - 380);
          const steps = 8;
          for (let i = 1; i <= steps; i++) {
            const p = i / steps;
            const px = b.x + fk.dx * (1.4 - p * 0.9);
            const py = b.y - 380 + (320 * p);
            const jitter = i === steps ? 0 : (i % 2 === 0 ? -18 : 18) * (fIdx === 0 ? 1 : 0.7) * alpha;
            ctx.lineTo(px + jitter, py);
          }
          ctx.stroke();

          if (fIdx === 0) {
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 3.5 * alpha + 1;
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }

    /**
     * 道具专属像素爆发特效（震荡气罐引爆 + 护盾药剂破碎光甲）
     */
    _drawItemFx(ctx, list) {
      if (!list || !list.length) return;
      const ink = "#160d1f";
      for (const fx of list) {
        const progress = 1 - fx.life / fx.maxLife;
        const alpha = Math.max(0, 1 - progress * 0.92);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(fx.x, fx.y);

        if (fx.style === "air_canister") {
          // 脚下像素高压气罐引爆 + 6 道高速旋风像素风刃向外横扫
          const r = 24 + progress * 108;
          if (progress < 0.45) {
            const hop = -Math.sin((progress / 0.45) * Math.PI) * 18;
            ctx.fillStyle = ink;
            ctx.fillRect(-10, -24 + hop, 20, 26);
            ctx.fillStyle = "#38bdf8";
            ctx.fillRect(-8, -22 + hop, 16, 22);
            ctx.fillStyle = "#e0f2fe";
            ctx.fillRect(-6, -18 + hop, 6, 14);
            ctx.fillStyle = "#facc15";
            ctx.fillRect(-8, -12 + hop, 16, 4);
          }
          for (let i = 0; i < 6; i++) {
            const ang = progress * 6.5 + (i / 6) * Math.PI * 2;
            const bx = Math.cos(ang) * r;
            const by = -32 + Math.sin(ang) * (r * 0.36);
            ctx.save();
            ctx.translate(bx, by);
            ctx.rotate(ang + Math.PI * 0.5);
            ctx.fillStyle = i % 2 === 0 ? "#38bdf8" : "#e0f2fe";
            ctx.fillRect(-16, -4, 32, 8);
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(-10, -2, 20, 4);
            ctx.restore();
          }
          ctx.strokeStyle = "#e0f2fe";
          ctx.lineWidth = Math.max(2, 6 * (1 - progress));
          ctx.beginPath();
          ctx.ellipse(0, -24, r * 1.05, r * 0.38, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else if (fx.style === "shield_serum") {
          // 护盾药剂炸裂：金色六角护盾块环绕炸开 + 顶部像素药瓶闪影
          const r = 18 + progress * 72;
          if (progress < 0.35) {
            const rise = -46 - progress * 48;
            ctx.fillStyle = ink;
            ctx.fillRect(-8, rise - 12, 16, 20);
            ctx.fillStyle = "#f59e0b";
            ctx.fillRect(-6, rise - 10, 12, 16);
            ctx.fillStyle = "#fef08a";
            ctx.fillRect(-4, rise - 8, 5, 10);
          }
          for (let i = 0; i < 6; i++) {
            const ang = progress * 4 + (i / 6) * Math.PI * 2;
            const px = Math.round(Math.cos(ang) * r);
            const py = Math.round(-44 + Math.sin(ang) * r * 0.85);
            ctx.fillStyle = ink;
            ctx.fillRect(px - 7, py - 7, 14, 14);
            ctx.fillStyle = i % 2 === 0 ? "#f59e0b" : "#fef08a";
            ctx.fillRect(px - 5, py - 5, 10, 10);
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(px - 2, py - 2, 4, 4);
          }
        }
        ctx.restore();
      }
    }

    _drawPetAttack(ctx, pet) {
      const alpha = Math.min(1, (pet.life / pet.maxLife) * 2.4);
      const progress = 1 - pet.life / pet.maxLife;
      const ink = "#160d1f";
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pet.x, pet.y);

      // 地面复古街头像素召唤法阵（双层霓虹环 + 像素四角印记）
      const ringColor =
        pet.visual === "toxic_lizard"
          ? "#c084fc"
          : pet.visual === "neon_python"
          ? "#22d3ee"
          : "#38bdf8";
      ctx.fillStyle = "rgba(18, 9, 24, 0.55)";
      ctx.beginPath();
      ctx.ellipse(0, 3, 82, 26, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = ringColor;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, 2, 78, 24, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "#fef08a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 2, 58, 17, 0, 0, Math.PI * 2);
      ctx.stroke();

      // 宠物实体绘制：街头斗蛙 / 毒雾蜥蜴 / 霓虹巨蟒（全部升级为高清像素硬描边街机造型）
      ctx.scale(pet.facing, 1);
      if (pet.visual === "neon_python") {
        // 1. 霓虹巨蟒：破地而出的重甲分段霓虹像素巨蟒 + 张口电光獠牙猛咬
        const lungeX = 34 + Math.min(1, progress * 1.45) * 185;
        const segments = 9;
        for (let s = 0; s < segments; s++) {
          const t = s / (segments - 1);
          const sx = -24 + t * (lungeX + 24);
          const sy = -8 - Math.sin(t * Math.PI) * 66 - Math.sin(progress * 20 + s * 0.9) * 5;
          const r = 13 + Math.sin(t * Math.PI) * 5;
          ctx.fillStyle = ink;
          ctx.fillRect(Math.round(sx - r - 2), Math.round(sy - r - 2), Math.round(r * 2 + 4), Math.round(r * 2 + 4));
          ctx.fillStyle = s % 2 === 0 ? "#0891b2" : "#0e7490";
          ctx.fillRect(Math.round(sx - r), Math.round(sy - r), Math.round(r * 2), Math.round(r * 2));
          ctx.fillStyle = "#22d3ee";
          ctx.fillRect(Math.round(sx - r + 3), Math.round(sy - r + 2), Math.round(r * 1.5), Math.round(r * 0.9));
          ctx.fillStyle = "#fef08a";
          ctx.fillRect(Math.round(sx - 3), Math.round(sy - r + 4), 6, 4);
        }

        // 霸气像素巨蟒头部 + 怒张大口 + 霓虹獠牙 + 咬击冲击电弧
        const hx = Math.round(lungeX + 8);
        const hy = -34;
        ctx.fillStyle = ink;
        ctx.fillRect(hx - 20, hy - 20, 48, 36);
        ctx.fillStyle = "#0e7490";
        ctx.fillRect(hx - 18, hy - 18, 44, 22);
        ctx.fillStyle = "#22d3ee";
        ctx.fillRect(hx - 14, hy - 16, 36, 10);
        // 怒张下颚与猩红口腔
        ctx.fillStyle = "#9f1239";
        ctx.fillRect(hx + 2, hy + 2, 22, 10);
        // 上下锋利像素獠牙
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(hx + 16, hy + 2, 5, 9);
        ctx.fillRect(hx + 6, hy + 2, 4, 7);
        ctx.fillRect(hx + 18, hy + 8, 4, 6);
        // 炽亮金眼与额冠
        ctx.fillStyle = "#fde047";
        ctx.fillRect(hx + 6, hy - 12, 10, 6);
        ctx.fillStyle = "#160d1f";
        ctx.fillRect(hx + 11, hy - 11, 3, 4);
        if (progress > 0.14 && progress < 0.72) {
          ctx.strokeStyle = "#e0f2fe";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(hx + 24, hy + 4, 26 + progress * 30, -0.9, 0.9);
          ctx.stroke();
        }
      } else if (pet.visual === "toxic_lizard") {
        // 2. 毒雾蜥蜴：朋克荧光背刺巨蜥 + 翻涌像素紫绿毒雾与上升酸泡
        const puff = Math.sin(Math.min(1, progress * 3) * Math.PI) * 5;
        ctx.translate(10, -4);

        // 粗壮像素尾与四肢
        ctx.fillStyle = ink;
        ctx.fillRect(-62, -24, 30, 14);
        ctx.fillRect(-38, -14, 16, 18);
        ctx.fillRect(8, -14, 16, 18);
        ctx.fillStyle = "#581c87";
        ctx.fillRect(-60, -22, 26, 10);
        ctx.fillRect(-36, -12, 12, 14);
        ctx.fillRect(10, -12, 12, 14);

        // 巨蜥厚实像素躯干 + 荧光绿毒刺背脊
        ctx.fillStyle = ink;
        ctx.fillRect(-44, -48 - puff * 0.5, 72, 38);
        ctx.fillStyle = "#6b21a8";
        ctx.fillRect(-42, -46 - puff * 0.5, 68, 34);
        ctx.fillStyle = "#a855f7";
        ctx.fillRect(-38, -44 - puff * 0.5, 58, 16);
        // 荧光酸绿背刺
        for (let sp = 0; sp < 4; sp++) {
          const spx = -36 + sp * 16;
          ctx.fillStyle = ink;
          ctx.fillRect(spx - 1, -58 - puff * 0.5, 10, 12);
          ctx.fillStyle = "#a3e635";
          ctx.fillRect(spx + 1, -56 - puff * 0.5, 6, 8);
        }

        // 巨蜥像素头 + 鼓腮 + 亮黄毒眼 + 分叉毒舌
        ctx.fillStyle = ink;
        ctx.fillRect(18, -54, 34, 30);
        ctx.fillStyle = "#9333ea";
        ctx.fillRect(20, -52, 30, 26);
        ctx.fillStyle = "#d8b4fe";
        ctx.fillRect(22, -50, 22, 9);
        ctx.fillStyle = "#fde047";
        ctx.fillRect(36, -46, 9, 7);
        ctx.fillStyle = ink;
        ctx.fillRect(40, -45, 3, 5);
        ctx.fillStyle = "#a3e635";
        ctx.fillRect(50, -34, 14, 4);

        // 宽范围像素毒雾云团 + 漂浮毒液气泡
        if (progress > 0.08 && progress < 0.88) {
          const expand = Math.min(1, (progress - 0.08) / 0.25);
          const clouds = [
            { x: 96, y: -38, rx: 46 * expand, ry: 30 * expand, c: "rgba(147, 51, 234, 0.72)" },
            { x: 152, y: -26, rx: 56 * expand, ry: 34 * expand, c: "rgba(168, 85, 247, 0.68)" },
            { x: 204, y: -42, rx: 42 * expand, ry: 28 * expand, c: "rgba(192, 132, 252, 0.62)" },
            { x: 126, y: -54, rx: 38 * expand, ry: 22 * expand, c: "rgba(163, 230, 53, 0.45)" },
          ];
          for (const cl of clouds) {
            ctx.fillStyle = cl.c;
            ctx.fillRect(Math.round(cl.x - cl.rx), Math.round(cl.y - cl.ry), Math.round(cl.rx * 2), Math.round(cl.ry * 2));
          }
          // 上升像素荧光毒泡
          for (let b = 0; b < 8; b++) {
            const bx = 70 + b * 22;
            const by = -18 - ((progress * 90 + b * 17) % 58);
            ctx.fillStyle = b % 2 === 0 ? "#a3e635" : "#f3e8ff";
            ctx.fillRect(Math.round(bx), Math.round(by), 7, 7);
          }
        }
      } else {
        // 3. 街头斗蛙：戴红头带+街头墨镜的肌肉像素斗蛙 + 巨型高压像素水炮
        const hopY = -Math.sin(Math.min(1, progress * 2.4) * Math.PI) * 28;
        ctx.translate(16 + progress * 20, hopY);

        // 斗蛙强壮像素后腿与前掌
        ctx.fillStyle = ink;
        ctx.fillRect(-44, -22, 26, 24);
        ctx.fillRect(14, -18, 22, 20);
        ctx.fillStyle = "#c2410c";
        ctx.fillRect(-42, -20, 22, 20);
        ctx.fillRect(16, -16, 18, 16);

        // 斗蛙宽阔像素躯干 + 米黄鼓腹 + 街头红头带
        ctx.fillStyle = ink;
        ctx.fillRect(-38, -62, 76, 52);
        ctx.fillStyle = "#ea580c";
        ctx.fillRect(-36, -60, 72, 48);
        ctx.fillStyle = "#fb923c";
        ctx.fillRect(-32, -56, 62, 18);
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(-10, -34, 44, 20);
        // 街头红头带与飘带
        ctx.fillStyle = "#dc2626";
        ctx.fillRect(-36, -54, 72, 9);
        ctx.fillRect(-52, -52, 18, 6);
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(-28, -52, 14, 3);
        // 鼓起的大蛙眼 + 霓虹像素墨镜
        ctx.fillStyle = ink;
        ctx.fillRect(6, -74, 28, 18);
        ctx.fillStyle = "#fde047";
        ctx.fillRect(8, -72, 24, 14);
        ctx.fillStyle = "#160d1f";
        ctx.fillRect(14, -69, 18, 8);
        ctx.fillStyle = "#38bdf8";
        ctx.fillRect(16, -67, 14, 4);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(18, -67, 5, 2);

        // 巨型多层高压像素水炮 + 激浪泡沫水花
        if (progress > 0.1 && progress < 0.84) {
          const waveLen = 78 + Math.min(1, (progress - 0.1) / 0.3) * 175;
          const bx = 36;
          const by = -38;
          ctx.fillStyle = ink;
          ctx.fillRect(bx, by - 24, Math.round(waveLen), 48);
          ctx.fillStyle = "#0284c7";
          ctx.fillRect(bx + 2, by - 21, Math.round(waveLen - 4), 42);
          ctx.fillStyle = "#38bdf8";
          ctx.fillRect(bx + 2, by - 14, Math.round(waveLen - 4), 28);
          ctx.fillStyle = "#e0f2fe";
          ctx.fillRect(bx + 2, by - 6, Math.round(waveLen - 8), 12);
          // 冲击前沿巨型水花像素块
          const tipX = Math.round(bx + waveLen);
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(tipX - 10, by - 32, 14, 14);
          ctx.fillRect(tipX - 6, by + 18, 14, 14);
          ctx.fillStyle = "#bae6fd";
          ctx.fillRect(tipX - 2, by - 18, 16, 36);
          // 沿程飞溅水珠
          for (let d = 0; d < 6; d++) {
            const dx = bx + 20 + d * (waveLen / 6);
            const dy = by + (d % 2 === 0 ? -30 : 26) + Math.sin(progress * 30 + d) * 6;
            ctx.fillStyle = d % 2 === 0 ? "#ffffff" : "#7dd3fc";
            ctx.fillRect(Math.round(dx), Math.round(dy), 7, 7);
          }
        }
      }

      ctx.restore();
    }

    _drawAfterimages(ctx, afterimages) {
      for (const a of afterimages) {
        const lifeRatio = Math.max(0, a.life / a.maxLife);
        const sheet = a.charId && this.spriteSheets ? this.spriteSheets[a.charId] : null;
        const atkSheet = a.charId && this.spriteSheets ? this.spriteSheets[`${a.charId}_atk`] : null;
        const s1Sheet = a.charId && this.spriteSheets ? this.spriteSheets[`${a.charId}_skill1`] : null;
        const ultSheet = a.charId && this.spriteSheets ? this.spriteSheets[`${a.charId}_ult`] : null;
        if (a.cloneSlash) {
          // 苍岚大招专属：带冲刺轨迹线 + 像素精灵残影分身
          ctx.save();
          ctx.globalAlpha = lifeRatio * 0.55;
          ctx.strokeStyle = a.color;
          ctx.lineWidth = 4 * lifeRatio + 1;
          ctx.beginPath();
          ctx.moveTo(a.fromX, a.fromY - 46);
          ctx.lineTo(a.x, a.y - a.z - 46);
          ctx.stroke();

          if (atkSheet && atkSheet.loaded) {
            const cFrame = Math.abs(a.weaponAngle || 0) > 0.3 ? { row: 0, col: 2 } : { row: 1, col: 2 };
            const tinted = this._getTintedSpriteCanvas(atkSheet, cFrame.row, cFrame.col, a.color);
            if (tinted) {
              const sc = atkSheet.drawScale || 0.67;
              ctx.globalAlpha = Math.min(0.88, lifeRatio * 0.95);
              ctx.translate(a.x, a.y - a.z);
              ctx.scale(a.facing * sc, sc);
              ctx.imageSmoothingEnabled = false;
              ctx.drawImage(tinted, -atkSheet.centerX, -atkSheet.footY);
            }
            ctx.restore();
            continue;
          }

          if (sheet && sheet.loaded) {
            const cFrame = Math.abs(a.weaponAngle || 0) > 0.3 ? { row: 2, col: 2 } : { row: 3, col: 3 };
            const tinted = this._getTintedSpriteCanvas(sheet, cFrame.row, cFrame.col, a.color);
            if (tinted) {
              const sc = sheet.drawScale || 2.05;
              ctx.globalAlpha = Math.min(0.88, lifeRatio * 0.95);
              ctx.translate(a.x, a.y - a.z);
              ctx.scale(a.facing * sc, sc);
              ctx.imageSmoothingEnabled = false;
              ctx.drawImage(tinted, -sheet.centerX, -sheet.footY);
            }
            ctx.restore();
            continue;
          }

          // 回退：分身剪影
          ctx.globalAlpha = Math.min(0.9, lifeRatio * 0.95);
          ctx.translate(a.x, a.y - a.z);
          ctx.scale(a.facing, 1);
          ctx.rotate(0.32);

          // 像素黑青边缘光与躯干剪影
          ctx.fillStyle = "#120918";
          ctx.fillRect(-15, -65, 30, 38);
          ctx.fillStyle = a.color;
          ctx.fillRect(-13, -63, 26, 34);
          // 疾风双腿剪影
          ctx.strokeStyle = a.color;
          ctx.lineWidth = 8;
          ctx.beginPath();
          ctx.moveTo(-4, -30);
          ctx.lineTo(-18, -4);
          ctx.moveTo(4, -30);
          ctx.lineTo(20, -4);
          ctx.stroke();
          // 头部与反戴帽轮廓 + 亮白墨镜闪光
          ctx.fillStyle = a.color;
          ctx.fillRect(-12, -88, 24, 22);
          ctx.fillRect(-19, -91, 31, 9);
          ctx.fillStyle = "#fff8e6";
          ctx.fillRect(2, -80, 10, 4);
          // 挥出光棒斩击姿态
          ctx.save();
          ctx.translate(22, -52);
          ctx.rotate(a.weaponAngle || 0.2);
          ctx.fillStyle = "#fff8e6";
          ctx.fillRect(-2, -3, 38, 6);
          ctx.fillStyle = a.color;
          ctx.fillRect(-4, -5, 42, 2);
          ctx.restore();

          ctx.restore();
          continue;
        }

        if (ultSheet && ultSheet.loaded && a.state === "ultimate") {
          const uFrame = a.z > 4 ? { row: 1, col: 2 } : { row: 0, col: 3 };
          const tinted = this._getTintedSpriteCanvas(ultSheet, uFrame.row, uFrame.col, a.color);
          if (tinted) {
            const sc = ultSheet.drawScale || 0.76;
            ctx.save();
            ctx.globalAlpha = lifeRatio * 0.56;
            ctx.translate(a.x, a.y - a.z);
            ctx.scale(a.facing * sc, sc);
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(tinted, -ultSheet.centerX, -ultSheet.footY);
            ctx.restore();
            continue;
          }
        }

        if (s1Sheet && s1Sheet.loaded && a.state === "skill1") {
          const tinted = this._getTintedSpriteCanvas(s1Sheet, 0, 2, a.color);
          if (tinted) {
            const sc = s1Sheet.drawScale || 0.85;
            ctx.save();
            ctx.globalAlpha = lifeRatio * 0.5;
            ctx.translate(a.x, a.y - a.z);
            ctx.scale(a.facing * sc, sc);
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(tinted, -s1Sheet.centerX, -s1Sheet.footY);
            ctx.restore();
            continue;
          }
        }

        if (atkSheet && atkSheet.loaded && (a.animPose === "slide" || a.state === "attack")) {
          const gFrame = a.animPose === "slide" ? { row: 2, col: 2 } : { row: 1, col: 3 };
          const tinted = this._getTintedSpriteCanvas(atkSheet, gFrame.row, gFrame.col, a.color);
          if (tinted) {
            const sc = atkSheet.drawScale || 0.67;
            ctx.save();
            ctx.globalAlpha = lifeRatio * 0.55;
            ctx.translate(a.x, a.y - a.z);
            ctx.scale(a.facing * sc, sc);
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(tinted, -atkSheet.centerX, -atkSheet.footY);
            ctx.restore();
            continue;
          }
        }

        if (sheet && sheet.loaded) {
          const gFrame =
            a.animPose === "slide"
              ? { row: 3, col: 0 }
              : a.state === "attack"
              ? { row: 3, col: 3 }
              : { row: 4, col: 0 };
          const tinted = this._getTintedSpriteCanvas(sheet, gFrame.row, gFrame.col, a.color);
          if (tinted) {
            const sc = sheet.drawScale || 2.05;
            ctx.save();
            ctx.globalAlpha = lifeRatio * 0.55;
            ctx.translate(a.x, a.y - a.z);
            ctx.scale(a.facing * sc, sc);
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(tinted, -sheet.centerX, -sheet.footY);
            ctx.restore();
            continue;
          }
        }

        const alpha = lifeRatio * 0.45;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(a.x, a.y - a.z);
        ctx.fillStyle = a.color;
        ctx.beginPath();
        ctx.roundRect(-14, -64, 28, 60, 8);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, -76, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    _drawGroundRings(ctx, rings) {
      for (const r of rings) {
        const alpha = Math.max(0, r.life / r.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 4 * alpha + 1;
        ctx.beginPath();
        ctx.ellipse(r.x, r.y - r.z, r.radius, r.radius * r.depthRatio, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    _drawGroundCracks(ctx, cracks) {
      if (!cracks || !cracks.length) return;
      for (const c of cracks) {
        const alpha = Math.min(1, (c.life / c.maxLife) * 2.4);
        const radX = c.enhanced ? 52 : 40;
        const radY = c.enhanced ? 20 : 15;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(Math.round(c.x), Math.round(c.y));

        // 焦黑轰碎地坑底色
        ctx.fillStyle = "#160d18";
        ctx.beginPath();
        ctx.ellipse(0, 0, radX, radY, 0, 0, Math.PI * 2);
        ctx.fill();

        // 锯齿状烈焰地裂纹（橙红 + 亮黄岩浆芯）
        ctx.strokeStyle = c.enhanced ? "#facc15" : "#f97316";
        ctx.lineWidth = c.enhanced ? 3.5 : 2.5;
        const spokes = [
          [-radX * 0.9, -radY * 0.4, -radX * 0.35, -radY * 0.1],
          [radX * 0.9, radY * 0.35, radX * 0.3, radY * 0.1],
          [-radX * 0.65, radY * 0.7, -radX * 0.2, radY * 0.2],
          [radX * 0.65, -radY * 0.65, radX * 0.22, -radY * 0.2],
          [0, -radY * 0.9, 4, -radY * 0.25],
          [0, radY * 0.85, -4, radY * 0.25],
        ];
        for (const [x1, y1, x2, y2] of spokes) {
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(x2, y2);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        }

        // 炽亮熔岩裂缝核心与碎石块
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(-10, -3, 20, 6);
        ctx.fillStyle = "#4d3538";
        ctx.fillRect(-radX * 0.72, -radY * 0.6, 8, 6);
        ctx.fillRect(radX * 0.55, radY * 0.3, 9, 6);
        ctx.fillRect(-radX * 0.35, radY * 0.5, 7, 5);
        ctx.restore();
      }
    }

    _drawGiantFists(ctx, fists) {
      if (!fists || !fists.length) return;
      for (const f of fists) {
        const progress = 1 - f.life / f.maxLife;
        const alpha = Math.min(1, (f.life / f.maxLife) * 3.0);
        const travel = Math.min(1, progress * 2.6) * (f.enhanced ? 245 : 205);
        const scale = (f.enhanced ? 1.22 : 1.0) * (0.78 + Math.min(1, progress * 3.5) * 0.34);

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(Math.round(f.x + f.facing * travel), Math.round(f.y - f.z));
        ctx.scale(f.facing * scale, scale);

        // 后方超长烈焰冲刺尾流 + 破空音爆环
        ctx.fillStyle = "rgba(239, 68, 68, 0.55)";
        ctx.fillRect(-210, -42, 165, 84);
        ctx.fillStyle = "rgba(249, 115, 22, 0.72)";
        ctx.fillRect(-185, -30, 145, 60);
        ctx.fillStyle = "rgba(254, 240, 138, 0.85)";
        ctx.fillRect(-150, -14, 115, 28);

        // 破空白色冲击圆环
        ctx.strokeStyle = "rgba(255, 248, 220, 0.88)";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(-36, 0, 18, 62, 0, 0, Math.PI * 2);
        ctx.stroke();

        // 复古高清像素巨型烈焰拳头
        const ink = "#160d1f";
        ctx.fillStyle = ink;
        ctx.fillRect(-56, -50, 128, 100);
        ctx.fillStyle = "#c9382b";
        ctx.fillRect(-52, -46, 120, 92);
        ctx.fillStyle = "#f97316";
        ctx.fillRect(-44, -40, 106, 78);
        ctx.fillStyle = "#facc15";
        ctx.fillRect(-26, -34, 84, 34);

        // 前方 4 块重装烈焰像素指关节
        for (let k = 0; k < 4; k++) {
          const ky = -42 + k * 21;
          ctx.fillStyle = ink;
          ctx.fillRect(34, ky, 38, 19);
          ctx.fillStyle = f.enhanced ? "#fff8e6" : "#fef08a";
          ctx.fillRect(38, ky + 3, 30, 13);
          ctx.fillStyle = "#f97316";
          ctx.fillRect(38, ky + 11, 30, 5);
        }

        // 下方扣紧的大拇指像素块
        ctx.fillStyle = ink;
        ctx.fillRect(-6, 18, 52, 28);
        ctx.fillStyle = "#facc15";
        ctx.fillRect(-2, 22, 44, 20);
        ctx.fillStyle = "#fff8e6";
        ctx.fillRect(2, 24, 34, 7);

        // 拳头前沿炽热火焰尖刺
        ctx.fillStyle = f.enhanced ? "#fff8e6" : "#fef08a";
        ctx.fillRect(68, -28, 14, 10);
        ctx.fillRect(72, -6, 18, 12);
        ctx.fillRect(66, 16, 14, 10);

        ctx.restore();
      }
    }

    _drawSlashes(ctx, slashes) {
      for (const s of slashes) {
        const alpha = Math.max(0, s.life / s.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(s.x, s.y - s.z);
        ctx.scale(s.facing, 1);
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.style === "heavySlash" ? 9 : 6;
        ctx.lineCap = "round";
        ctx.shadowColor = s.color;
        ctx.shadowBlur = 12;

        ctx.beginPath();
        if (s.style === "upperSlash") {
          ctx.arc(-8, 12, s.radius, -Math.PI * 0.72, Math.PI * 0.15);
        } else {
          ctx.arc(-14, 0, s.radius, -Math.PI * 0.42, Math.PI * 0.42);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    /**
     * 绘制磐岳爆体真身二技能：贯穿全 Y 轴（顶路至底路）的巨大金绿大剑裂空斩波
     */
    _drawCrossYSlashes(ctx, list) {
      if (!list || !list.length) return;
      const arena = StreetArena.CONFIG.arena;
      const topY = arena.yMin - 34;
      const botY = arena.yMax + 26;
      const spanH = botY - topY;
      const midY = (topY + botY) * 0.5;

      for (const s of list) {
        const progress = 1 - s.life / s.maxLife;
        const alpha = Math.max(0, 1 - progress * 0.9);
        const sweepX = s.x + s.facing * (progress * 32 - 14);
        const waveW = 46 * (1 - progress * 0.45);

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(sweepX, midY);
        ctx.scale(s.facing, 1);

        // 贯穿全 Y 轴的翡翠外层剑压光幕
        ctx.fillStyle = "rgba(74, 222, 128, 0.42)";
        ctx.beginPath();
        ctx.moveTo(-waveW * 0.9, -spanH * 0.54);
        ctx.quadraticCurveTo(waveW * 1.45, 0, -waveW * 0.9, spanH * 0.54);
        ctx.quadraticCurveTo(waveW * 0.25, 0, -waveW * 0.9, -spanH * 0.54);
        ctx.closePath();
        ctx.fill();

        // 耀金主斩击弯月（从最上路撕裂到最下路）
        ctx.fillStyle = s.accentColor || "#fef08a";
        ctx.beginPath();
        ctx.moveTo(-waveW * 0.45, -spanH * 0.52);
        ctx.quadraticCurveTo(waveW * 1.25, 0, -waveW * 0.45, spanH * 0.52);
        ctx.quadraticCurveTo(waveW * 0.55, 0, -waveW * 0.45, -spanH * 0.52);
        ctx.closePath();
        ctx.fill();

        // 炽白剑刃核心裂线
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = Math.max(2, 6 * (1 - progress));
        ctx.beginPath();
        ctx.moveTo(-waveW * 0.15, -spanH * 0.48);
        ctx.quadraticCurveTo(waveW * 0.95, 0, -waveW * 0.15, spanH * 0.48);
        ctx.stroke();

        // 三条 Y 轴身位横贯剑气裂痕（清晰标示全 Y 轴覆盖）
        for (const ly of [-spanH * 0.34, 0, spanH * 0.34]) {
          ctx.fillStyle = "#fef08a";
          ctx.fillRect(-110, Math.round(ly - 2), 220, 4);
          ctx.fillStyle = "#4ade80";
          ctx.fillRect(-95, Math.round(ly + 2), 190, 3);
        }

        ctx.restore();
      }
    }

    _drawImpactFlashes(ctx, flashes) {
      if (!flashes || !flashes.length) return;
      for (const fl of flashes) {
        const progress = 1 - fl.life / fl.maxLife;
        const alpha = Math.max(0, 1 - progress);
        const r = fl.radius * (0.45 + progress * 0.85);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(fl.x, fl.y - fl.z);
        ctx.rotate(fl.rot);

        // 扩散冲击外环
        ctx.strokeStyle = fl.color;
        ctx.lineWidth = (fl.heavy ? 4.5 : 2.5) * alpha;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2);
        ctx.stroke();

        // 四角街机爆裂十字星（白芯 + 霓虹边）
        ctx.fillStyle = "#ffffff";
        ctx.shadowColor = fl.color;
        ctx.shadowBlur = fl.heavy ? 18 : 10;
        const spikes = fl.heavy ? 6 : 4;
        ctx.beginPath();
        for (let i = 0; i < spikes * 2; i++) {
          const ang = (i * Math.PI) / spikes;
          const dist = i % 2 === 0 ? r * 1.15 : r * 0.22;
          const px = Math.cos(ang) * dist;
          const py = Math.sin(ang) * dist;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    _drawParticles(ctx, particles) {
      for (const p of particles) {
        const alpha = Math.max(0, p.life / p.maxLife);
        ctx.save();
        ctx.globalAlpha = p.isSmoke ? alpha * 0.65 : alpha;
        const sz = Math.max(2, Math.round(p.size * 2 * (p.isSmoke ? 1.4 - alpha * 0.4 : alpha)));
        const px = Math.round(p.x - sz * 0.5);
        const py = Math.round(p.y - p.z - sz * 0.5);
        // 复古锐利方块像素火花（带深色边，清晰不糊）
        if (!p.isSmoke && sz >= 4) {
          ctx.fillStyle = "#160d1f";
          ctx.fillRect(px - 1, py - 1, sz + 2, sz + 2);
        }
        ctx.fillStyle = p.color;
        ctx.fillRect(px, py, sz, sz);
        ctx.restore();
      }
    }

    _drawFloatingTexts(ctx, texts) {
      for (const t of texts) {
        const alpha = Math.max(0, Math.min(1, (t.life / t.maxLife) * 1.6));
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `900 ${Math.round(20 * t.scale)}px "Consolas", "Courier New", "Microsoft YaHei", monospace`;
        ctx.textAlign = "center";
        // 古早街机硬边像素重影
        ctx.fillStyle = "#120918";
        ctx.fillText(t.text, Math.round(t.x) + 3, Math.round(t.y - t.z) + 3);
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#160d1f";
        ctx.strokeText(t.text, Math.round(t.x), Math.round(t.y - t.z));
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, Math.round(t.x), Math.round(t.y - t.z));
        ctx.restore();
      }
    }

    _drawCutIn(ctx, cutIn) {
      const w = this.width;
      const h = this.height;
      const progress = 1 - cutIn.timer / cutIn.duration;
      const slide = Math.min(1, progress * 4.5);

      ctx.save();
      // 90年代街机风格超级必杀特写横幅（暗紫底 + 复古金红双线镶边 + 扫描线）
      const bandY = Math.round(h * 0.35);
      const bandH = 144;
      const grad = ctx.createLinearGradient(0, bandY, w, bandY + bandH);
      grad.addColorStop(0, "#160d20");
      grad.addColorStop(0.5, cutIn.color);
      grad.addColorStop(1, "#160d20");

      ctx.fillStyle = grad;
      ctx.globalAlpha = 0.94;
      ctx.fillRect(0, bandY, w, bandH);

      // 横幅内复古扫描线纹路
      ctx.fillStyle = "rgba(14, 8, 22, 0.24)";
      for (let sy = bandY; sy < bandY + bandH; sy += 6) {
        ctx.fillRect(0, sy, w, 2);
      }

      // 经典街机双色像素边框
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#120918";
      ctx.fillRect(0, bandY - 4, w, 4);
      ctx.fillRect(0, bandY + bandH, w, 4);
      ctx.fillStyle = "#f2c166";
      ctx.fillRect(0, bandY, w, 4);
      ctx.fillRect(0, bandY + bandH - 4, w, 4);
      ctx.fillStyle = "#fff3c4";
      ctx.fillRect(0, bandY + 4, w, 2);
      ctx.fillRect(0, bandY + bandH - 6, w, 2);

      // 文字滑入（带硬边像素投影）
      const textX = Math.round(w * 0.5 + (1 - slide) * (cutIn.side === "p1" ? -260 : 260));
      ctx.textAlign = "center";
      ctx.font = '900 18px "Consolas", "Courier New", "Microsoft YaHei", monospace';
      ctx.fillStyle = "#120918";
      ctx.fillText(`★ ${cutIn.fighterName} ★`, textX + 2, bandY + 48);
      ctx.fillStyle = "#ffe99e";
      ctx.fillText(`★ ${cutIn.fighterName} ★`, textX, bandY + 46);

      ctx.font = 'italic 900 48px "Consolas", "Courier New", "Microsoft YaHei", monospace';
      ctx.fillStyle = "#120918";
      ctx.fillText(cutIn.title, textX + 5, bandY + 110);
      ctx.lineWidth = 6;
      ctx.strokeStyle = "#180d22";
      ctx.strokeText(cutIn.title, textX, bandY + 105);
      ctx.fillStyle = "#fff8e6";
      ctx.fillText(cutIn.title, textX, bandY + 105);
      ctx.restore();
    }

    _drawCountdown(ctx, countdownTimer, fightBannerTimer) {
      const cx = this.width * 0.5;
      const cy = this.height * 0.45;
      ctx.save();

      if (countdownTimer > 0) {
        const num = Math.ceil(countdownTimer);
        const frac = countdownTimer - Math.floor(countdownTimer); // 1 -> 0
        const progress = 1 - frac; // 0 -> 1 within each second
        const scale = 1.48 - Math.min(1, progress * 3.5) * 0.48;

        // 复古暗紫聚焦横幅 + 金边像素镶条
        ctx.fillStyle = "rgba(18, 10, 26, 0.56)";
        ctx.fillRect(0, cy - 82, this.width, 164);
        ctx.fillStyle = "rgba(242, 193, 102, 0.65)";
        ctx.fillRect(0, cy - 82, this.width, 3);
        ctx.fillRect(0, cy + 79, this.width, 3);

        // 阶梯方框冲击波（更具古早像素味）
        const boxR = Math.round(44 + progress * 88);
        ctx.strokeStyle = `rgba(242, 193, 102, ${Math.max(0, 0.8 - progress * 0.8)})`;
        ctx.lineWidth = 4;
        ctx.strokeRect(cx - boxR, cy + 6 - boxR * 0.72, boxR * 2, boxR * 1.44);

        // 顶部街机提示文字
        ctx.textAlign = "center";
        ctx.font = '900 18px "Consolas", "Courier New", "Microsoft YaHei", monospace';
        ctx.fillStyle = "#120918";
        ctx.fillText("ROUND 1 · READY", cx + 2, cy - 46);
        ctx.fillStyle = "#ffe99e";
        ctx.fillText("ROUND 1 · READY", cx, cy - 48);

        // 巨型复古倒数数字 3 -> 2 -> 1
        ctx.translate(cx, cy + 38);
        ctx.scale(scale, scale);
        ctx.font = 'italic 900 108px "Consolas", "Courier New", monospace';
        ctx.fillStyle = "#120918";
        ctx.fillText(String(num), 6, 6);
        ctx.lineWidth = 10;
        ctx.strokeStyle = "#1b0e24";
        ctx.strokeText(String(num), 0, 0);

        const grad = ctx.createLinearGradient(0, -80, 0, 10);
        grad.addColorStop(0, "#fff8e6");
        grad.addColorStop(0.5, "#ffd875");
        grad.addColorStop(1, "#d9532b");
        ctx.fillStyle = grad;
        ctx.fillText(String(num), 0, 0);
      } else if (fightBannerTimer > 0) {
        const ratio = fightBannerTimer / 0.7; // 1 -> 0
        const alpha = Math.min(1, ratio * 2.2);
        const scale = 1.32 - Math.min(1, (1 - ratio) * 4) * 0.32;

        ctx.globalAlpha = alpha;
        const bandGrad = ctx.createLinearGradient(0, cy - 58, this.width, cy + 58);
        bandGrad.addColorStop(0, "rgba(22, 12, 32, 0)");
        bandGrad.addColorStop(0.22, "rgba(184, 48, 38, 0.86)");
        bandGrad.addColorStop(0.5, "rgba(232, 134, 42, 0.92)");
        bandGrad.addColorStop(0.78, "rgba(184, 48, 38, 0.86)");
        bandGrad.addColorStop(1, "rgba(22, 12, 32, 0)");
        ctx.fillStyle = bandGrad;
        ctx.fillRect(0, cy - 58, this.width, 116);
        ctx.fillStyle = "#ffe99e";
        ctx.fillRect(0, cy - 58, this.width, 3);
        ctx.fillRect(0, cy + 55, this.width, 3);

        ctx.translate(cx, cy + 20);
        ctx.scale(scale, scale);
        ctx.textAlign = "center";
        ctx.font = 'italic 900 66px "Consolas", "Courier New", "Microsoft YaHei", monospace';
        ctx.fillStyle = "#120918";
        ctx.fillText("FIGHT! 开战!", 5, 5);
        ctx.lineWidth = 8;
        ctx.strokeStyle = "#180c20";
        ctx.strokeText("FIGHT! 开战!", 0, 0);
        ctx.fillStyle = "#fff8e6";
        ctx.fillText("FIGHT! 开战!", 0, 0);
      }

      ctx.restore();
    }

    _drawDebugBox(ctx, box, strokeColor, fillColor) {
      ctx.save();
      // 地面 Y 轴纵深范围投影
      ctx.strokeStyle = strokeColor;
      ctx.fillStyle = fillColor;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(box.x1, box.y - box.depthY, box.x2 - box.x1, box.depthY * 2);

      // 立体高度投影
      ctx.setLineDash([]);
      const topY = box.y - box.maxZ;
      const height = Math.max(8, box.maxZ - box.minZ);
      ctx.fillRect(box.x1, topY, box.x2 - box.x1, height);
      ctx.strokeRect(box.x1, topY, box.x2 - box.x1, height);
      ctx.restore();
    }
  }

  StreetArena.Renderer = Renderer;
})(window);

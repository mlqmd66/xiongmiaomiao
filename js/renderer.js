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

      // 实时飘动的月夜火光微尘与萤火（增强实时场景层次感）
      this.ambientMotes = [];
      for (let i = 0; i < 24; i++) {
        this.ambientMotes.push({
          x: Math.random() * 1200,
          y: Math.random() * 620,
          vx: (Math.random() - 0.5) * 24,
          vy: -(12 + Math.random() * 24),
          size: 1.4 + Math.random() * 2.6,
          phase: Math.random() * Math.PI * 2,
          warm: i % 3 !== 0,
        });
      }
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
      ctx.imageSmoothingEnabled = false;

      // ===== 世界空间渲染（裁剪到左右黑边之间的有效视口）=====
      ctx.save();
      if (maskW > 0) {
        ctx.beginPath();
        ctx.rect(maskW, 0, activeW, this.height);
        ctx.clip();
      }
      ctx.translate(maskW, 0);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-clampedCamX, -clampedCamY);

      // 1. 背景与 2.5D 决斗场地板（3 身位 Y 轴）
      this._drawArenaBackground(ctx, game, worldW, worldH);

      // 2. 地面光环特效
      this._drawGroundRings(ctx, game.effects.rings);

      // 3. 残影
      this._drawAfterimages(ctx, game.effects.afterimages);

      // 4. 收集并按 Y 纵深排序渲染实体（斗士 + 飞行道具 + 脱身警示桶 + 宠物）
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

      // 5. 落雷、斩击弧光、命中爆裂星光、粒子、微尘与伤害飘字
      this._drawLightningBolts(ctx, game.effects.bolts);
      this._drawSlashes(ctx, game.effects.slashes);
      this._drawImpactFlashes(ctx, game.effects.impactFlashes);
      this._drawParticles(ctx, game.effects.particles);
      this._drawAmbientForeground(ctx, worldW, worldH);
      this._drawFloatingTexts(ctx, game.effects.floatingTexts);

      ctx.restore();

      // ===== 左右黑边遮罩（收窄摄影机水平视野，带细腻内边缘过渡）=====
      if (maskW > 0) {
        ctx.save();
        ctx.fillStyle = "#060811";
        ctx.fillRect(0, 0, maskW, this.height);
        ctx.fillRect(this.width - maskW, 0, maskW, this.height);

        // 内边缘微弱暗角过渡与细框线
        const leftEdgeGrad = ctx.createLinearGradient(maskW, 0, maskW + 26, 0);
        leftEdgeGrad.addColorStop(0, "rgba(6, 8, 17, 0.72)");
        leftEdgeGrad.addColorStop(1, "rgba(6, 8, 17, 0)");
        ctx.fillStyle = leftEdgeGrad;
        ctx.fillRect(maskW, 0, 26, this.height);

        const rightEdgeGrad = ctx.createLinearGradient(this.width - maskW - 26, 0, this.width - maskW, 0);
        rightEdgeGrad.addColorStop(0, "rgba(6, 8, 17, 0)");
        rightEdgeGrad.addColorStop(1, "rgba(6, 8, 17, 0.72)");
        ctx.fillStyle = rightEdgeGrad;
        ctx.fillRect(this.width - maskW - 26, 0, 26, this.height);

        ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
        ctx.fillRect(maskW - 1, 0, 1.5, this.height);
        ctx.fillRect(this.width - maskW - 0.5, 0, 1.5, this.height);
        ctx.restore();
      }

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
      const bleed = 40;

      // 1. 霓虹都市夜空渐变（街头竞技场氛围）
      const skyGrad = ctx.createLinearGradient(0, -bleed, 0, floorTop);
      skyGrad.addColorStop(0, "#090b1a");
      skyGrad.addColorStop(0.55, "#191334");
      skyGrad.addColorStop(1, "#3b1b47");
      ctx.fillStyle = skyGrad;
      ctx.fillRect(-bleed, -bleed, w + bleed * 2, floorTop + bleed);

      // 2. 远处霓虹天际线与城市楼群
      const buildings = [
        { x: -10, bw: 92, bh: 170, neon: "#38bdf8" },
        { x: 90, bw: 76, bh: 128, neon: null },
        { x: 174, bw: 110, bh: 196, neon: "#f43f5e" },
        { x: 294, bw: 84, bh: 145, neon: null },
        { x: 386, bw: 126, bh: 215, neon: "#facc15" },
        { x: 522, bw: 96, bh: 158, neon: "#22d3ee" },
        { x: 626, bw: 118, bh: 204, neon: "#a855f7" },
        { x: 754, bw: 86, bh: 142, neon: null },
        { x: 848, bw: 122, bh: 188, neon: "#fb923c" },
        { x: 978, bw: 110, bh: 156, neon: "#38bdf8" },
      ];
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        const by = floorTop - b.bh;
        ctx.fillStyle = i % 2 === 0 ? "#12152b" : "#171a33";
        ctx.fillRect(b.x, by, b.bw, b.bh);

        // 城市建筑稀疏灯窗
        ctx.fillStyle = "rgba(253, 224, 71, 0.22)";
        for (let wy = by + 16; wy < floorTop - 60; wy += 20) {
          for (let wx = b.x + 12; wx < b.x + b.bw - 14; wx += 18) {
            if ((wx + wy + i * 7) % 3 !== 0) {
              ctx.fillRect(wx, wy, 7, 9);
            }
          }
        }

        // 屋顶霓虹招牌灯条
        if (b.neon) {
          const pulse = 0.68 + Math.sin(this.envTime * 2.4 + i * 1.3) * 0.28;
          ctx.save();
          ctx.globalAlpha = pulse;
          ctx.fillStyle = b.neon;
          ctx.shadowColor = b.neon;
          ctx.shadowBlur = 14;
          ctx.fillRect(b.x + 12, by + 6, b.bw - 24, 4);
          ctx.restore();
        }
      }

      // 3. 中央巨型街头霓虹灯牌「STREET ARENA」
      ctx.save();
      const signX = w * 0.5;
      const signY = floorTop - 134;
      const signPulse = 0.85 + Math.sin(this.envTime * 3.1) * 0.15;
      ctx.fillStyle = "rgba(10, 12, 26, 0.84)";
      ctx.strokeStyle = `rgba(56, 189, 248, ${0.75 * signPulse})`;
      ctx.lineWidth = 2.5;
      ctx.shadowColor = "#38bdf8";
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.roundRect(signX - 118, signY - 26, 236, 48, 8);
      ctx.fill();
      ctx.stroke();

      ctx.font = "900 20px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#fde047";
      ctx.shadowColor = "#f97316";
      ctx.shadowBlur = 12;
      ctx.fillText("STREET ARENA", signX, signY - 2);
      ctx.restore();

      // 4. 街头铁丝网围栏 + 混凝土涂鸦矮墙 + 探照灯柱
      ctx.save();
      // 混凝土涂鸦墙基座
      const wallGrad = ctx.createLinearGradient(0, floorTop - 44, 0, floorTop);
      wallGrad.addColorStop(0, "#2b3042");
      wallGrad.addColorStop(1, "#1e2230");
      ctx.fillStyle = wallGrad;
      ctx.fillRect(-bleed, floorTop - 42, w + bleed * 2, 42);

      // 街头涂鸦色带与喷漆几何条
      ctx.fillStyle = "rgba(244, 63, 94, 0.45)";
      ctx.fillRect(110, floorTop - 32, 90, 10);
      ctx.fillStyle = "rgba(56, 189, 248, 0.48)";
      ctx.fillRect(185, floorTop - 22, 115, 8);
      ctx.fillStyle = "rgba(250, 204, 21, 0.5)";
      ctx.fillRect(w - 310, floorTop - 32, 120, 9);
      ctx.fillStyle = "rgba(168, 85, 247, 0.45)";
      ctx.fillRect(w - 220, floorTop - 20, 95, 8);

      // 上层金属铁丝网（斜向菱形网格）
      ctx.strokeStyle = "rgba(148, 163, 184, 0.2)";
      ctx.lineWidth = 1;
      const fenceTop = floorTop - 102;
      const fenceBot = floorTop - 42;
      for (let fx = -bleed; fx < w + bleed + 80; fx += 18) {
        ctx.beginPath();
        ctx.moveTo(fx, fenceTop);
        ctx.lineTo(fx - 46, fenceBot);
        ctx.moveTo(fx - 46, fenceTop);
        ctx.lineTo(fx, fenceBot);
        ctx.stroke();
      }
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-bleed, fenceTop);
      ctx.lineTo(w + bleed, fenceTop);
      ctx.moveTo(-bleed, fenceBot);
      ctx.lineTo(w + bleed, fenceBot);
      ctx.stroke();

      // 高杆球场探照灯与体积光锥
      for (let x = 95; x < w; x += 220) {
        const flicker = 0.88 + Math.sin(this.envTime * 2.8 + x * 0.05) * 0.12;
        ctx.fillStyle = "#334155";
        ctx.fillRect(x - 4, fenceTop - 32, 8, floorTop - fenceTop + 32);
        // 灯头
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(x - 14, fenceTop - 40, 28, 10);
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(x - 11, fenceTop - 33, 22, 4);
        // 向下柔和光束
        const coneGrad = ctx.createLinearGradient(x, fenceTop - 28, x, floorTop + 80);
        coneGrad.addColorStop(0, `rgba(254, 249, 195, ${0.2 * flicker})`);
        coneGrad.addColorStop(1, "rgba(254, 249, 195, 0)");
        ctx.fillStyle = coneGrad;
        ctx.beginPath();
        ctx.moveTo(x - 12, fenceTop - 29);
        ctx.lineTo(x + 12, fenceTop - 29);
        ctx.lineTo(x + 68, floorTop + 80);
        ctx.lineTo(x - 68, floorTop + 80);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 5. 2.5D 街头柏油球场地板（带深灰沥青质感 + 霓虹球场边线）
      const floorGrad = ctx.createLinearGradient(0, floorTop, 0, h + bleed);
      floorGrad.addColorStop(0, "#2f3545");
      floorGrad.addColorStop(0.55, "#232836");
      floorGrad.addColorStop(1, "#161924");
      ctx.fillStyle = floorGrad;
      ctx.fillRect(-bleed, floorTop, w + bleed * 2, h - floorTop + bleed);

      // 3 身位 Y 轴清晰球场跑道与标线
      ctx.save();
      const lanes = arena.laneCount || 3;
      const laneH = (arena.yMax - arena.yMin) / lanes;
      for (let i = 0; i < lanes; i++) {
        if (i % 2 === 1) {
          ctx.fillStyle = "rgba(56, 189, 248, 0.04)";
          ctx.fillRect(
            arena.xMin - 24,
            arena.yMin + i * laneH,
            arena.xMax - arena.xMin + 48,
            laneH
          );
        }
      }

      // 球场漆面横线（3 身位清晰定位）
      ctx.strokeStyle = "rgba(226, 232, 240, 0.16)";
      ctx.lineWidth = 1.6;
      for (let i = 0; i <= lanes; i++) {
        const y = arena.yMin + laneH * i;
        ctx.beginPath();
        ctx.moveTo(arena.xMin - 24, y);
        ctx.lineTo(arena.xMax + 24, y);
        ctx.stroke();
      }

      // 透视球场纵线
      const cols = 10;
      const vanishX = w * 0.5;
      ctx.strokeStyle = "rgba(148, 163, 184, 0.1)";
      for (let i = 0; i <= cols; i++) {
        const topX = arena.xMin + ((arena.xMax - arena.xMin) * i) / cols;
        const botX = vanishX + (topX - vanishX) * 1.16;
        ctx.beginPath();
        ctx.moveTo(topX, floorTop);
        ctx.lineTo(botX, h + bleed);
        ctx.stroke();
      }

      // 中央街头竞技圆环与喷漆「K.O.」标志
      const centerY = (arena.yMin + arena.yMax) * 0.5;
      ctx.strokeStyle = "rgba(56, 189, 248, 0.28)";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(w * 0.5, centerY, 132, 42, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "rgba(250, 204, 21, 0.25)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(w * 0.5, centerY, 92, 28, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.font = "900 22px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "rgba(255, 255, 255, 0.11)";
      ctx.fillText("KO", w * 0.5, centerY + 1);

      // 左右街头黄黑警示边界柱与可战边线
      const leftBound = arena.xMin - 28;
      const rightBound = arena.xMax + 28;
      const barH = arena.yMax - arena.yMin + 24;
      for (const bx of [leftBound - 6, rightBound - 2]) {
        ctx.fillStyle = "#facc15";
        ctx.fillRect(bx, arena.yMin - 18, 8, barH);
        ctx.fillStyle = "#0f172a";
        for (let sy = arena.yMin - 14; sy < arena.yMin - 18 + barH; sy += 18) {
          ctx.fillRect(bx, sy, 8, 8);
        }
      }

      ctx.strokeStyle = "rgba(250, 204, 21, 0.34)";
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 6]);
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
        const alpha = 0.26 + Math.sin(this.envTime * 2.4 + m.phase) * 0.18;
        ctx.fillStyle = m.warm
          ? `rgba(250, 204, 21, ${alpha})`
          : `rgba(56, 189, 248, ${alpha * 0.95})`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.size, 0, Math.PI * 2);
        ctx.fill();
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

      // 2. 角色本体（动态多段关键帧姿态 + 打击挤压拉伸 + 卡肉受击抖动）
      ctx.save();
      const vibX =
        fighter.hitShakeTimer > 0
          ? Math.sin(this.envTime * 95) * (fighter.hitFlashTimer > 0 ? 4.5 : 2.5)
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
        const stepSpec = fighter.config.normalCombo[fighter.comboStep] || {};
        const inWindup = fighter.stateTimer < (stepSpec.startup || 0.06);
        const inActive = !inWindup && fighter.stateTimer <= (stepSpec.activeEnd || 0.16);
        const pose = stepSpec.animPose || (fighter.comboStep === 0 ? "jab" : fighter.comboStep === 1 ? "kick" : fighter.comboStep === 2 ? "uppercut" : "heavySmash");

        if (pose === "jab") {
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

        if (spec.type === "multi_dash" || spec.type === "lightning_charge") {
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
        if (ultStyle === "dash_flurry") {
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

      // 街头外套飘带 / 卫衣帽绳（随动作速度和朝向摆动）
      const scarfWave = Math.sin(fighter.animTime * (isAttacking ? 24 : 14)) * (isAttacking ? 10 : 6);
      ctx.strokeStyle = colors.scarf;
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-8, -58);
      ctx.quadraticCurveTo(-24, -54 + scarfWave, -38, -44 + scarfWave * 1.3);
      ctx.stroke();

      // 后手臂（增强立体前后层次）
      ctx.strokeStyle = bodyColor;
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.moveTo(-6, -55);
      ctx.lineTo(backArmX, backArmY);
      ctx.stroke();
      ctx.fillStyle = trimColor;
      ctx.beginPath();
      ctx.arc(backArmX, backArmY, 5, 0, Math.PI * 2);
      ctx.fill();

      // 双腿（工装运动裤 + 膝盖动态屈伸）
      ctx.strokeStyle = "#181d2b";
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(-5, -30);
      ctx.lineTo(backLegX, backLegY);
      ctx.moveTo(5, -30);
      ctx.lineTo(frontLegX, frontLegY);
      ctx.stroke();

      // 街头高亮运动鞋
      ctx.fillStyle = trimColor;
      ctx.fillRect(backLegX - 6, backLegY - 3, 13, 6);
      ctx.fillRect(frontLegX - 5, frontLegY - 3, 13, 6);
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(backLegX - 6, backLegY + 2, 13, 2);
      ctx.fillRect(frontLegX - 5, frontLegY + 2, 13, 2);

      // 街头机能夹克 / 卫衣躯干
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.roundRect(-15, -64, 30, 36, 9);
      ctx.fill();

      // 夹克反光拉链条与街头斜纹徽带
      ctx.fillStyle = trimColor;
      ctx.fillRect(-15, -42, 30, 6);
      ctx.fillStyle = colors.accent;
      ctx.fillRect(2, -62, 4, 30);

      // 头部
      ctx.fillStyle = fighter.hitFlashTimer > 0 ? "#ffffff" : "#fde2c4";
      ctx.beginPath();
      ctx.arc(0, -76, 13, 0, Math.PI * 2);
      ctx.fill();

      // 街头棒球帽 / 潮流短发 + 霓虹运动护目镜
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.arc(-2, -80, 13, Math.PI, Math.PI * 2);
      ctx.lineTo(11, -84);
      ctx.lineTo(-14, -84);
      ctx.fill();

      // 街头帽檐 / 潮流头带
      ctx.fillStyle = colors.headband;
      ctx.fillRect(-13, -86, 28, 6);
      ctx.fillRect(8, -83, 10, 3);

      // 街头反光墨镜 / 锐利眼神
      ctx.fillStyle = colors.accent;
      ctx.fillRect(3, -78, 9, 4);

      // 前手臂与武器姿态
      ctx.strokeStyle = bodyColor;
      ctx.lineWidth = 8.5;
      ctx.beginPath();
      ctx.moveTo(6, -55);
      ctx.lineTo(frontArmX, frontArmY);
      ctx.stroke();

      // 武器绘制（霓虹球棒 / 爆裂拳套 / 双刃短棍 / 重装铁拳，随 weaponAngle 真实挥动）
      ctx.save();
      ctx.translate(frontArmX, frontArmY);
      ctx.rotate(weaponAngle);
      if (fighter.config.weapon === "bat") {
        ctx.strokeStyle = colors.accent;
        ctx.lineWidth = isAttacking ? 6.5 : 4.5;
        ctx.beginPath();
        ctx.moveTo(-2, 0);
        ctx.lineTo(isAttacking ? 36 : 24, 0);
        ctx.stroke();
        ctx.strokeStyle = colors.primary;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(10, 0);
        ctx.lineTo(isAttacking ? 34 : 22, 0);
        ctx.stroke();
      } else if (fighter.config.weapon === "glove" || fighter.config.weapon === "gauntlet") {
        ctx.fillStyle = trimColor;
        ctx.beginPath();
        ctx.arc(5, 0, isAttacking ? 11.5 : 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = colors.accent;
        ctx.lineWidth = 2.2;
        ctx.stroke();
      } else {
        ctx.fillStyle = colors.accent;
        ctx.beginPath();
        ctx.moveTo(22, 0);
        ctx.lineTo(3, -6);
        ctx.lineTo(3, 6);
        ctx.closePath();
        ctx.fill();
      }
      // 技能前摇武器/拳头蓄力亮点（清晰提示技能出手）
      if (isWindupGlint) {
        ctx.fillStyle = "#ffffff";
        ctx.shadowColor = colors.primary;
        ctx.shadowBlur = 16;
        ctx.beginPath();
        ctx.arc(8, 0, 7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 护盾药剂金色霸体光圈
      if (fighter.superArmorTimer > 0) {
        ctx.strokeStyle = "rgba(251, 191, 36, 0.9)";
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.ellipse(0, -44, 34, 48, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 技能能量光晕
      if (fighter.state === "skill1" || fighter.state === "skill2" || fighter.state === "ultimate") {
        ctx.strokeStyle = colors.primary;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, -46, 36 + Math.sin(fighter.animTime * 30) * 5, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();

      // 头顶简短状态标签（P1 / P2）
      ctx.save();
      ctx.font = "bold 11px sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = fighter.slot === "p1" ? "#7dd3fc" : "#fdba74";
      ctx.fillText(fighter.slot.toUpperCase(), screenX, screenY - 98);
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

      // 地面阴影
      ctx.save();
      ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
      ctx.beginPath();
      ctx.ellipse(proj.x, proj.y + 2, 26, 9, 0, 0, Math.PI * 2);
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
        // 宠物·机械猎犬小队高速冲锋渲染（3 只并排突袭）
        ctx.scale(proj.facing, 1);
        const offsets = [
          { dx: 18, dy: 0 },
          { dx: -16, dy: -16 },
          { dx: -12, dy: 16 },
        ];
        for (let i = 0; i < offsets.length; i++) {
          const o = offsets[i];
          const bounce = Math.sin(proj.age * 28 + i * 1.8) * 4;
          ctx.save();
          ctx.translate(o.dx, o.dy + bounce);
          // 速度残影线
          ctx.strokeStyle = "rgba(254, 240, 138, 0.65)";
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(-42, 4);
          ctx.lineTo(-16, 4);
          ctx.stroke();
          // 猎犬躯干
          ctx.fillStyle = "#92400e";
          ctx.beginPath();
          ctx.ellipse(0, 6, 20, 11, 0, 0, Math.PI * 2);
          ctx.fill();
          // 猎犬头与项圈
          ctx.fillStyle = "#b45309";
          ctx.beginPath();
          ctx.arc(18, 0, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#dc2626";
          ctx.fillRect(10, 4, 5, 8);
          ctx.fillStyle = "#fef08a";
          ctx.fillRect(21, -3, 4, 2.5);
          ctx.restore();
        }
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
      } else {
        // 风刃旋风渲染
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
      for (const b of bolts) {
        const alpha = Math.max(0, b.life / b.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = b.color;
        ctx.shadowColor = b.color;
        ctx.shadowBlur = 22;
        ctx.lineWidth = 7 * alpha + 2;
        ctx.lineCap = "round";

        // 锯齿状天雷柱
        ctx.beginPath();
        ctx.moveTo(b.x, b.y - 380);
        const steps = 8;
        for (let i = 1; i <= steps; i++) {
          const ty = b.y - 380 + (380 * i) / steps;
          const jitter = i === steps ? 0 : (i % 2 === 0 ? -18 : 18) * alpha;
          ctx.lineTo(b.x + jitter, ty);
        }
        ctx.stroke();

        // 中心亮白雷芯
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 3 * alpha + 1;
        ctx.stroke();
        ctx.restore();
      }
    }

    _drawPetAttack(ctx, pet) {
      const alpha = Math.min(1, (pet.life / pet.maxLife) * 2.2);
      const progress = 1 - pet.life / pet.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pet.x, pet.y);

      // 地面街头召唤霓虹圈
      ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 2, 76, 24, 0, 0, Math.PI * 2);
      ctx.stroke();

      // 宠物实体绘制：街头斗蛙 / 毒雾蜥蜴 / 霓虹巨蟒
      ctx.scale(pet.facing, 1);
      if (pet.visual === "neon_python") {
        // 霓虹巨蟒（破地盘旋冲刺的青蓝巨蟒）
        const lungeX = 35 + progress * 175;
        ctx.strokeStyle = "#0891b2";
        ctx.lineWidth = 24;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-20, -6);
        ctx.quadraticCurveTo(lungeX * 0.45, -74, lungeX, -32);
        ctx.stroke();

        ctx.strokeStyle = "#22d3ee";
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.moveTo(-16, -6);
        ctx.quadraticCurveTo(lungeX * 0.45, -74, lungeX, -32);
        ctx.stroke();

        // 蛇头与獠牙
        ctx.fillStyle = "#0e7490";
        ctx.beginPath();
        ctx.ellipse(lungeX + 12, -32, 24, 14, 0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        ctx.arc(lungeX + 18, -37, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(lungeX + 26, -28);
        ctx.lineTo(lungeX + 36, -20);
        ctx.lineTo(lungeX + 22, -22);
        ctx.closePath();
        ctx.fill();
      } else if (pet.visual === "toxic_lizard") {
        // 毒雾蜥蜴（紫色巨型宠物 + 宽范围荧光毒雾）
        ctx.translate(10, -4);
        ctx.fillStyle = "#6b21a8";
        ctx.beginPath();
        ctx.ellipse(-8, -28, 46, 24, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#a855f7";
        ctx.beginPath();
        ctx.ellipse(26, -34, 24, 18, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        ctx.arc(34, -40, 5, 0, Math.PI * 2);
        ctx.fill();

        if (progress > 0.1 && progress < 0.85) {
          const mistGrad = ctx.createRadialGradient(110, -32, 16, 110, -32, 128);
          mistGrad.addColorStop(0, "rgba(216, 180, 254, 0.82)");
          mistGrad.addColorStop(0.55, "rgba(147, 51, 234, 0.6)");
          mistGrad.addColorStop(1, "rgba(107, 33, 168, 0)");
          ctx.fillStyle = mistGrad;
          ctx.beginPath();
          ctx.ellipse(110, -32, 128, 54, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        const hopY = -Math.sin(Math.min(1, progress * 2.5) * Math.PI) * 26;
        ctx.translate(16 + progress * 22, hopY);

        ctx.fillStyle = "#ea580c";
        ctx.beginPath();
        ctx.ellipse(0, -34, 42, 30, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fef08a";
        ctx.beginPath();
        ctx.ellipse(10, -24, 28, 18, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#7c2d12";
        ctx.fillRect(-26, -42, 20, 12);
        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        ctx.arc(24, -52, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(22, -54, 7, 3);

        if (progress > 0.12 && progress < 0.78) {
          const waveLen = 70 + progress * 170;
          const waveGrad = ctx.createLinearGradient(34, -36, 34 + waveLen, -36);
          waveGrad.addColorStop(0, "rgba(224, 242, 254, 0.95)");
          waveGrad.addColorStop(0.5, "rgba(56, 189, 248, 0.85)");
          waveGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
          ctx.fillStyle = waveGrad;
          ctx.beginPath();
          ctx.ellipse(34 + waveLen * 0.5, -36, waveLen * 0.5, 28, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    }

    _drawAfterimages(ctx, afterimages) {
      for (const a of afterimages) {
        const alpha = (a.life / a.maxLife) * 0.45;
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
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y - p.z, p.size * (p.isSmoke ? 1.4 - alpha * 0.4 : alpha), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    _drawFloatingTexts(ctx, texts) {
      for (const t of texts) {
        const alpha = Math.max(0, Math.min(1, (t.life / t.maxLife) * 1.6));
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `900 ${Math.round(20 * t.scale)}px "Segoe UI", sans-serif`;
        ctx.textAlign = "center";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "rgba(0,0,0,0.85)";
        ctx.strokeText(t.text, t.x, t.y - t.z);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, t.x, t.y - t.z);
        ctx.restore();
      }
    }

    _drawCutIn(ctx, cutIn) {
      const w = this.width;
      const h = this.height;
      const progress = 1 - cutIn.timer / cutIn.duration;
      const slide = Math.min(1, progress * 4.5);

      ctx.save();
      // 动感斜切终极横幅
      const bandY = h * 0.36;
      const bandH = 140;
      const grad = ctx.createLinearGradient(0, bandY, w, bandY + bandH);
      grad.addColorStop(0, "#0f172a");
      grad.addColorStop(0.5, cutIn.color);
      grad.addColorStop(1, "#0f172a");

      ctx.fillStyle = grad;
      ctx.globalAlpha = 0.92;
      ctx.fillRect(0, bandY, w, bandH);

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, bandY, w, 4);
      ctx.fillRect(0, bandY + bandH - 4, w, 4);

      // 文字滑入
      const textX = w * 0.5 + (1 - slide) * (cutIn.side === "p1" ? -260 : 260);
      ctx.globalAlpha = 1;
      ctx.textAlign = "center";
      ctx.font = "900 18px sans-serif";
      ctx.fillStyle = "#fef08a";
      ctx.fillText(cutIn.fighterName, textX, bandY + 46);

      ctx.font = "italic 900 46px sans-serif";
      ctx.lineWidth = 6;
      ctx.strokeStyle = "rgba(0,0,0,0.75)";
      ctx.strokeText(cutIn.title, textX, bandY + 104);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(cutIn.title, textX, bandY + 104);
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
        const scale = 1.5 - Math.min(1, progress * 3.5) * 0.5;

        // 柔和聚焦横幅条
        ctx.fillStyle = "rgba(7, 10, 22, 0.42)";
        ctx.fillRect(0, cy - 82, this.width, 164);

        // 扩散能量光环
        ctx.strokeStyle = `rgba(251, 191, 36, ${Math.max(0, 0.85 - progress * 0.85)})`;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(cx, cy + 8, 46 + progress * 95, 0, Math.PI * 2);
        ctx.stroke();

        // 顶部提示文字
        ctx.textAlign = "center";
        ctx.font = "900 18px sans-serif";
        ctx.fillStyle = "#fde68a";
        ctx.fillText("READY · 准备迎战", cx, cy - 48);

        // 巨型倒数数字 3 -> 2 -> 1
        ctx.translate(cx, cy + 36);
        ctx.scale(scale, scale);
        ctx.font = 'italic 900 108px "Segoe UI", sans-serif';
        ctx.lineWidth = 10;
        ctx.strokeStyle = "rgba(15, 23, 42, 0.92)";
        ctx.strokeText(String(num), 0, 0);

        const grad = ctx.createLinearGradient(0, -80, 0, 10);
        grad.addColorStop(0, "#ffffff");
        grad.addColorStop(0.5, "#fef08a");
        grad.addColorStop(1, "#f97316");
        ctx.fillStyle = grad;
        ctx.shadowColor = "rgba(249, 115, 22, 0.8)";
        ctx.shadowBlur = 24;
        ctx.fillText(String(num), 0, 0);
      } else if (fightBannerTimer > 0) {
        const ratio = fightBannerTimer / 0.7; // 1 -> 0
        const alpha = Math.min(1, ratio * 2.2);
        const scale = 1.35 - Math.min(1, (1 - ratio) * 4) * 0.35;

        ctx.globalAlpha = alpha;
        const bandGrad = ctx.createLinearGradient(0, cy - 58, this.width, cy + 58);
        bandGrad.addColorStop(0, "rgba(15, 23, 42, 0)");
        bandGrad.addColorStop(0.25, "rgba(234, 88, 12, 0.78)");
        bandGrad.addColorStop(0.5, "rgba(245, 158, 11, 0.88)");
        bandGrad.addColorStop(0.75, "rgba(234, 88, 12, 0.78)");
        bandGrad.addColorStop(1, "rgba(15, 23, 42, 0)");
        ctx.fillStyle = bandGrad;
        ctx.fillRect(0, cy - 58, this.width, 116);

        ctx.translate(cx, cy + 20);
        ctx.scale(scale, scale);
        ctx.textAlign = "center";
        ctx.font = 'italic 900 68px "Segoe UI", sans-serif';
        ctx.lineWidth = 8;
        ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
        ctx.strokeText("FIGHT! 决斗开始", 0, 0);
        ctx.fillStyle = "#ffffff";
        ctx.shadowColor = "rgba(254, 240, 138, 0.95)";
        ctx.shadowBlur = 20;
        ctx.fillText("FIGHT! 决斗开始", 0, 0);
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

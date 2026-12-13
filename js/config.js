(function (global) {
  const NinjaGame = (global.NinjaGame = global.NinjaGame || {});

  NinjaGame.CONFIG = {
    canvasWidth: 1200,
    canvasHeight: 620,

    // 2.5D 决斗场地图与可移动范围（更紧凑 X 轴 + 严格 3 身位 Y 轴）
    arena: {
      worldWidth: 1076,
      worldHeight: 620,
      xMin: 96,
      xMax: 980,         // X 轴再缩减 2 个身位(104px)，可战跨度 884px，节奏更紧凑
      yMin: 396,
      yMax: 552,         // Y 跨度 156px = 3 个标准身位（每身位 52px）
      laneCount: 3,
      laneHeight: 52,
      spawnOffsetX: 240, // 开局双方距场地中心各 240px（间距 480px，适中起手距离）
    },

    // 摄影机配置（跟随角色居中 + 两侧适度黑边收窄水平视角 + 严格钳制在地图范围内）
    camera: {
      zoom: 1.35,
      sideMaskWidth: 72,   // 左右两侧各加 72px 轻黑边（有效视口宽 1056px）
      smoothSpeed: 12,
      verticalBias: 48,
      airFollowRatio: 0.28,
    },

    // 物理与浮空参数（Z 轴代表离地高度，z >= 0）
    physics: {
      gravity: 1950,
      groundFriction: 15,
      airFriction: 2.2,
      bounceVelocityThreshold: 240,
      bounceDamping: 0.36,
    },

    // 街头竞技场战斗规则
    combat: {
      roundDuration: 60,
      maxChakra: 3,              // 能量豆上限 3 颗
      initialChakra: 1,          // 开局 1 颗能量豆
      subCooldown: 15,           // 替身冷却 15 秒
      subChakraCost: 1,          // 替身消耗 1 颗能量豆
      subInvulnDuration: 0.8,    // 替身短暂无敌
      subTeleportOffsetX: 84,    // 替身闪现到对手身后距离（适配紧凑场地）
      scrollCooldown: 14,        // 道具冷却 14 秒
      summonCooldown: 18,        // 宠物冷却 18 秒
      summonMaxCharges: 3,       // 每局宠物最多出战 3 只（按 1→2→3 顺序释放）
      wakeupDuration: 0.55,      // 倒地躺地时间
      wakeupInvulnDuration: 0.85,// 起身无敌时间
      protectionThreshold: 240,  // 单套连招伤害保护阈值（适配 60 秒对局节奏，防一套秒杀）
      comboTimeout: 1.5,         // 连击计数保持时间
      pushboxHalfWidth: 28,      // 实体碰撞体积 X 半宽（双人最小水平间距 56px）
      pushboxHalfDepthY: 16,     // 实体碰撞体积 Y 半厚（同身位贴身不可穿模，错开 1 身位可绕行）
      pushboxHeightZ: 82,        // 实体碰撞体积 Z 高度（浮空过高时可从头顶越过）
      defaultHurtbox: {
        halfWidth: 26,
        depthY: 20,              // 配合 52px 身位：错开 1 个完整身位即可躲避平A
        heightZ: 88,
      },
    },

    // 按键配置（支持 KeyboardEvent.code）
    keys: {
      p1: {
        up: ["KeyW"],
        down: ["KeyS"],
        left: ["KeyA"],
        right: ["KeyD"],
        attack: ["KeyJ"],
        skill1: ["KeyU"],
        skill2: ["KeyI"],
        ultimate: ["KeyO"],
        sub: ["KeyK"],
        scroll: ["KeyL"],
        summon: ["Space"],
      },
      p2: {
        up: ["ArrowUp"],
        down: ["ArrowDown"],
        left: ["ArrowLeft"],
        right: ["ArrowRight"],
        attack: ["Numpad1", "KeyN"],
        skill1: ["Numpad4", "KeyM"],
        skill2: ["Numpad5", "Comma"],
        ultimate: ["Numpad6", "Period"],
        sub: ["Numpad2", "Slash"],
        scroll: ["Numpad3", "Quote"],
        summon: ["Numpad0", "ShiftRight"],
      },
    },

    // 可选街头道具数据表（3 款不同流派实战道具）
    scrolls: {
      lightning_strike: {
        id: "lightning_strike",
        name: "道具 · 电磁雷塔",
        shortName: "雷塔",
        badge: "电",
        tag: "先手打断 · 扫地挑飞",
        desc: "前方部署高压电击柱，可扫地并挑飞对手接连招",
        type: "lightning",
        cooldown: 14,
        duration: 0.28,
        startup: 0.08,
        activeEnd: 0.2,
        damage: 45,
        hitstun: 0.46,
        knockbackX: 120,
        launchZ: 380,
        hitstop: 0.06,
        shake: 8,
        sweepGround: true,
        hitbox: { offsetX: 112, width: 126, depthY: 46, minZ: -10, maxZ: 180 },
        color: "#fde047",
        secondary: "#a16207",
      },
      super_armor: {
        id: "super_armor",
        name: "道具 · 护盾药剂",
        shortName: "护盾",
        badge: "盾",
        tag: "4.5秒霸体 · 强顶反打",
        desc: "激活街头能量护盾，受击免疫硬直与浮空，正面强打",
        type: "super_armor",
        cooldown: 18,
        duration: 0.2,
        buffDuration: 4.5,
        color: "#f59e0b",
        secondary: "#9a3412",
      },
      wind_cyclone: {
        id: "wind_cyclone",
        name: "道具 · 震荡气罐",
        shortName: "气罐",
        badge: "风",
        tag: "周身反手 · 移速提升",
        desc: "引爆压缩气罐刮起宽范围冲击波击飞，并获得 2.5 秒加速",
        type: "cyclone",
        cooldown: 15,
        duration: 0.32,
        startup: 0.06,
        activeEnd: 0.24,
        speedBoostDuration: 2.5,
        damage: 42,
        hitstun: 0.44,
        knockbackX: 185,
        launchZ: 340,
        hitstop: 0.055,
        shake: 7,
        sweepGround: true,
        hitbox: { offsetX: 0, width: 215, depthY: 68, minZ: -10, maxZ: 145 },
        color: "#38bdf8",
        secondary: "#0369a1",
      },
    },

    // 可选街头战斗宠物数据表（每局按 1→2→3 顺序召唤 3 只）
    summons: {
      gamakichi: {
        id: "gamakichi",
        name: "宠物 · 街头斗蛙",
        shortName: "斗蛙",
        badge: "蛙",
        tag: "高压水炮 · 强浮空连招",
        desc: "召唤街头斗蛙喷射宽范围高压水炮，高浮空扫地稳接连招",
        type: "burst",
        visual: "gamakichi",
        cooldown: 18,
        duration: 0.34,
        startup: 0.1,
        activeEnd: 0.28,
        damage: 68,
        hitstun: 0.52,
        knockbackX: 280,
        launchZ: 510,
        hitstop: 0.08,
        shake: 12,
        sweepGround: true,
        hitbox: { offsetX: 125, width: 235, depthY: 72, minZ: -10, maxZ: 195 },
        color: "#38bdf8",
        secondary: "#0369a1",
      },
      ninja_hounds: {
        id: "ninja_hounds",
        name: "宠物 · 机械猎犬",
        shortName: "猎犬",
        badge: "犬",
        tag: "高速冲锋 · 远距压场",
        desc: "召唤机械猎犬小队沿直线高速突袭全场，穿透压场起手极快",
        type: "projectile",
        visual: "hounds",
        cooldown: 16,
        duration: 0.26,
        fireTime: 0.08,
        projectile: {
          style: "hounds",
          offsetX: 44,
          speedX: 660,
          life: 1.05,
          width: 112,
          depthY: 62,
          minZ: -10,
          maxZ: 140,
          damage: 62,
          hitstun: 0.48,
          knockbackX: 220,
          launchZ: 420,
          hitstop: 0.07,
          shake: 9,
          sweepGround: true,
          pierce: true,
          color: "#fb923c",
          accentColor: "#fef08a",
        },
        color: "#fb923c",
        secondary: "#9a3412",
      },
      salamander: {
        id: "salamander",
        name: "宠物 · 毒雾蜥蜴",
        shortName: "毒蜥",
        badge: "蜥",
        tag: "荧光毒雾 · 封位反手",
        desc: "召唤毒雾蜥蜴喷吐超大 Y 轴荧光毒雾，覆盖双身位强力反打",
        type: "burst",
        visual: "salamander",
        cooldown: 19,
        duration: 0.36,
        startup: 0.1,
        activeEnd: 0.3,
        damage: 72,
        hitstun: 0.54,
        knockbackX: 200,
        launchZ: 390,
        hitstop: 0.085,
        shake: 11,
        sweepGround: true,
        hitbox: { offsetX: 105, width: 255, depthY: 86, minZ: -10, maxZ: 185 },
        color: "#c084fc",
        secondary: "#6b21a8",
      },
      blue_snake: {
        id: "blue_snake",
        name: "宠物 · 霓虹巨蟒",
        shortName: "巨蟒",
        badge: "蟒",
        tag: "破地突袭 · 高速斩杀",
        desc: "召唤霓虹巨蟒破开路面猛扑，高速突进咬击并高高挑飞对手",
        type: "burst",
        visual: "blue_snake",
        cooldown: 17,
        duration: 0.34,
        startup: 0.08,
        activeEnd: 0.26,
        damage: 75,
        hitstun: 0.52,
        knockbackX: 250,
        launchZ: 480,
        hitstop: 0.08,
        shake: 11,
        sweepGround: true,
        hitbox: { offsetX: 150, width: 250, depthY: 64, minZ: -10, maxZ: 190 },
        color: "#22d3ee",
        secondary: "#0e7490",
      },
    },
  };

  NinjaGame.SCROLL_LIST = Object.values(NinjaGame.CONFIG.scrolls);
  NinjaGame.SUMMON_LIST = Object.values(NinjaGame.CONFIG.summons);
})(window);

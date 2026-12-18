// Vanguard: mobile skirmish. Uses the project's independent ruleset only.
import './pocket.css';
import { createRenderer } from '@vanguard/render';
import { createBot } from '@vanguard/game';
import {
  isCellExplored,
  queueKindForType,
  ownedBuildingTypes,
  factoriesForQueue,
  ProductionItemState,
  QueueKind,
  type World,
} from '@vanguard/sim';
import { fetchAiDb, fetchRules, fetchMap, fetchAudioManifest } from './net.js';
import { loadField, resource, releaseTextures } from './pack.js';
import { buildClientAssets, houseColorFor, registerFreeMaps } from './assets.js';
import { buildSandbox, worldView } from './sim.js';
import { InputController } from './controls.js';
import { buildProgressPct } from './sidebar.js';
import { clientFogView } from './fog.js';
import { MinimapView } from './minimapView.js';
import { RallyOverlay } from './rallyOverlay.js';
import { SelectionOverlay } from './overlay.js';
import { GhostOverlay } from './ghost.js';
import { EffectsBridge } from './effects.js';
import { AttackPingQueue } from './attackPing.js';
import { MatchOverlay, formatDuration } from './matchOverlay.js';
import { SoundManager } from './sound.js';
import { SoundBridge } from './soundBridge.js';
import { AckController } from './ack.js';
import { startLoop } from './loop.js';
import { eventsDroppedOf, resumeScanIndex, filterFeedEvents } from './hud.js';

const el = (s: string) => document.getElementById(s)!;
const btn = (s: string) => el(s) as HTMLButtonElement;
const show = (s: string, on = true) => {
  el(s).hidden = !on;
};
const on = (s: string, fn: () => void) => {
  btn(s).onclick = fn;
};
const pressed = (s: string) => el(s).getAttribute('aria-pressed') === 'true';
const switchBtn = (s: string, state: boolean) => el(s).setAttribute('aria-pressed', String(state));
const later = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const names: Record<string, string> = {
  NACNST: '建造中心',
  SMCV: '基地车',
  NAPOWR: '发电站',
  NAREFN: '矿石精炼厂',
  NAHAND: '步兵营',
  NAWEAP: '战车工厂',
  NARADR: '雷达站',
  NALASR: '防御炮塔',
  E2: '步枪兵',
  HTNK: '重型坦克',
  HARV: '采矿车',
};
const hints: Record<string, string> = {
  NAPOWR: '提供 160 电力，解锁精炼厂、炮塔与兵营。',
  NAREFN: '随厂配发一辆采矿车，自动采矿并运回资金。',
  NAHAND: '训练步枪兵，守住基地和矿区。',
  NAWEAP: '生产重型坦克和额外采矿车。',
  NARADR: '接通小地图，轻点雷达可移动镜头。',
  NALASR: '自动向射程内的敌军射击。',
  E2: '低成本守备步兵，可连续点按排队。',
  HTNK: '集结后从侧面推进，适合攻击建筑和车辆。',
  HARV: '采集矿石，运回精炼厂换取资金。',
};
const arenas = [
  ['provinggrounds', '前沿靶场', '双方距离较近，先在矿区布防，挡住第一波进攻。'],
  ['plains', '北境平原', '开阔地带适合装甲部队展开。侦察敌方矿区，切断补给。'],
  ['straits', '双岸海峡', '水域阻挡行军，集结部队争夺陆路通道。'],
] as const;
const prefs = new URLSearchParams(location.search);
let chosen = Math.max(
  0,
  arenas.findIndex((a) => a[0] === prefs.get('map'))
);
let difficulty = ['easy', 'normal', 'hard'].includes(prefs.get('ai')!) ? prefs.get('ai')! : 'normal';
let rate = 2;
let active = false,
  paused = false,
  volume = true,
  sound: SoundManager | undefined;
let toastUntil = 0;
function notify(s: string, duration = 2300) {
  show('toast');
  el('toast').textContent = s;
  toastUntil = performance.now() + duration;
}
const icon: Record<string, string> = {
  build: 'M4 20V8l6 4V8l6 4V4h4v16ZM8 16h1m3 0h1m3 0h1',
  all: 'M2 20v-2q0-5 6-5t6 5v2M8 4a3.3 3.3 0 1 1-.01 0M15 5a3 3 0 1 1 0 6M16 14q6 0 6 5v1',
  box: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5M10 10h4v4h-4Z',
  attack: 'M4 4l16 16m-3 0 3-3M4 20 20 4l-1 5m1-5-5 1M4 17l3 3M5 9 4 4l5 1',
  stop: 'M5 5h14v14H5z',
  teams: 'M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4',
  homebase: 'M3 11l9-8 9 8M6 10v10h12V10m-8 10v-6h4v6',
};
for (const [id, path] of Object.entries(icon)) {
  btn(id).innerHTML =
    '<svg width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="' +
    path +
    '"/></svg><span>' +
    btn(id).textContent +
    '</span>';
}
function pause(yes: boolean) {
  paused = yes;
  if (active) sound?.active(volume && !yes);
  show('modal', yes);
}
function panel(title: string, content: string) {
  pause(true);
  el('panel').innerHTML =
    '<h2>' +
    title +
    '</h2>' +
    content +
    '<button class="accent" id="back">' +
    (active ? '继续对战' : '返回大厅') +
    '</button>';
  el('panel').scrollTop = 0;
  on('back', () => pause(false));
}
function guide() {
  panel(
    '操作手册',
    `
  <h3>01　展开基地</h3><p>红方是你，蓝方是电脑。点「展开基地」或选中基地车按 D。建发电站、精炼厂和兵营，精炼厂会派矿车自动采矿。</p>
  <h3>02　生产与放置</h3><p>在「生产」面板点建筑，进度完成后点「放置」，选基地附近的绿色位置，再确认。长按卡片或用右键撤销一项。电力不足会拖慢生产，雷达也会停机。</p>
  <h3>03　控制部队</h3><p>手机单指拖地图，双指缩放。点单位再点地面移动或点目标攻击。点「框选」再拖动。电脑左键框选，右键下令，滚轮缩放，方向键移动视角。</p>
  <h3>04　结束对战</h3><p>打开雷达后可点小地图定位。「全军」选中全部作战单位。「进攻」后指定行进目标，沿途遇敌会交火。向战场下方推进，摧毁蓝方基地，清除残余部队。</p>
 `
  );
}
function menu() {
  panel(
    '战局暂停',
    `<p>${arenas[chosen]![1]}　·　${el('timer').textContent}</p>
   <div class="pair"><button id="instructions">操作手册</button><button id="voice">声音　${
     volume ? '开' : '关'
   }</button>
   <button id="song">音乐　${sound?.muted ? '关' : '开'}</button><button id="leave">退出本局</button></div>`
  );
  on('instructions', guide);
  on('voice', () => {
    volume = !volume;
    menu();
  });
  on('song', () => {
    sound?.toggleMusicMute();
    menu();
  });
  on('leave', () => {
    panel('结束当前对战？', '<p>退出会丢失本局进度。</p><button id="quit">退出并返回大厅</button>');
    on('quit', () => location.replace(location.pathname));
  });
}
function refreshLobby() {
  el('maps')
    .querySelectorAll('button')
    .forEach((b, i) => b.classList.toggle('active', chosen === i));
  el('difficulty')
    .querySelectorAll('button')
    .forEach((b) => b.classList.toggle('active', difficulty === b.value));
  el('intel').textContent = arenas[chosen]![2];
}
function init() {
  for (const [i, a] of arenas.entries()) {
    const b = document.createElement('button');
    b.innerHTML = '<img alt="" src="./' + a[0] + '.png"><span>' + a[1] + '</span>';
    b.onclick = () => {
      chosen = i;
      refreshLobby();
    };
    el('maps').append(b);
  }
  el('difficulty')
    .querySelectorAll('button')
    .forEach(
      (b) =>
        (b.onclick = () => {
          difficulty = b.value;
          refreshLobby();
        })
    );
  on('guide', guide);
  switchBtn('fog', prefs.get('fog') === '1');
  try {
    switchBtn('music', localStorage.getItem('vanguard.music.muted') !== '1');
  } catch {}
  for (const k of ['music', 'fog']) on(k, () => switchBtn(k, !pressed(k)));
  on('retry', () => location.reload());
  refreshLobby();
  on('start', () => {
    btn('start').disabled = true;
    show('load');
    show('home', false);
    history.replaceState(
      null,
      '',
      '?map=' + arenas[chosen]![0] + '&ai=' + difficulty + '&fog=' + (pressed('fog') ? '1' : '0')
    );
    sound = new SoundManager('.');
    sound.active(true);
    if (sound.muted === pressed('music')) sound.toggleMusicMute();
    boot(sound).catch((e) => {
      console.error(e);
      el('status').textContent = /WebGL/i.test(String(e))
        ? '请在支持 WebGL 2 的 Safari 或 Chrome 中打开。'
        : '加载失败，请检查网络或更新浏览器。';
      show('retry');
    });
  });
}
function loading(percent: number, copy: string) {
  document.querySelector('progress')!.value = percent;
  el('status').textContent = copy;
}
async function boot(audio: SoundManager) {
  loading(12, '正在加载战场资源');
  await loadField();
  const arena = arenas[chosen]![0];
  registerFreeMaps(
    arenas.map((a) => a[0]),
    arena
  );
  loading(45, '正在布置矿区和出生点');
  await later();
  const [map, rules, aiDb, manifest] = await Promise.all([
    fetchMap(arena),
    fetchRules(),
    fetchAiDb(),
    fetchAudioManifest(),
  ]);
  const assets = await buildClientAssets(rules, map);
  releaseTextures();
  loading(78, '正在部署双方基地车');
  await later();
  const { world, spawns } = buildSandbox(map, rules);
  const bot = createBot({
    playerIndex: 1,
    seed: Math.floor(Math.random() * 100000) + 1,
    rules,
    aiDb,
    aiProfile: difficulty,
  });
  const canvas = el('game') as HTMLCanvasElement;
  const renderer = createRenderer(canvas, assets.renderAssets);
  const origin = spawns[0]!;
  const mode = pressed('fog') ? 'full' : 'shroud';
  const fog = clientFogView(world, 0, mode);
  const input = new InputController(world, renderer, canvas, {
    isCellExplored: (x, y) => isCellExplored(world, 0, x, y),
  });
  input.enableTouch();
  input.mobileInput = matchMedia('(pointer:coarse)').matches;
  show('hud');
  function resize() {
    const w = innerWidth,
      h = innerHeight;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    renderer.resize(w, h);
    renderer.setViewInset(
      el('timer').parentElement!.offsetHeight,
      w >= 1080 ? 238 : 0,
      el('dock').offsetHeight,
      0
    );
  }
  resize();
  window.addEventListener('resize', resize);
  renderer.zoom(innerWidth < 600 ? 0.69 : innerHeight < 530 ? 0.66 : 0.94);
  renderer.centerOnCell(origin.cellX, origin.cellY);
  for (const e of world.entities.valuesInOrder()) if (e.owner === 0) input.selected.add(e.id);
  const mini = new MinimapView(el('mini'), map, renderer, houseColorFor, 180, 138);
  mini.setFog(fog);
  const ping = new AttackPingQueue();
  mini.setPingQueue(ping);
  const view = worldView(world);
  const sel = new SelectionOverlay(el('overlay'), input, canvas);
  const rally = new RallyOverlay(el('overlay'), renderer, input);
  const ghost = new GhostOverlay(el('overlay'), renderer, input);
  const effects = new EffectsBridge(renderer.effects, renderer.effectArt, {
    localPlayer: 0,
    fogEnabled: true,
    mode,
  });
  const sfx = new SoundBridge(audio, manifest, 0, { localPlayer: 0, fogEnabled: true, mode }, ping);
  const ack = new AckController(audio, manifest, 0);
  const music = (manifest as { playlist?: string[] }).playlist;
  if (music?.length) audio.playPlaylist(music);
  const result = new MatchOverlay(el('score'), 0, audio, manifest);
  input.matchOverVisible = () => result.visible();
  const ui = {
    get selected() {
      return input.renderSelection();
    },
    fog,
    localPlayer: 0,
  };
  const update = await controls(world, input);
  let last = -999,
    finished = false;
  const draw = () => {
    const now = performance.now();
    input.updateCamera();
    input.updatePlacement();
    effects.pump(world, now);
    ack.onFrame(world, input.selected);
    renderer.render(view, ui);
    ghost.update(world);
    rally.update(world);
    sel.update();
    mini.update(world);
    if (now - last >= 105) {
      update();
      last = now;
    }
    if (world.game.global.matchOver) {
      result.update(world);
      finished = true;
      show('produce', false);
      show('shade', false);
    }
  };
  loading(97, '正在接通指挥频道');
  draw();
  await later();
  show('load', false);
  active = true;
  if (manifest.eva['BattleControlOnline']) audio.playEva(manifest.eva['BattleControlOnline']);
  const loop = startLoop(
    world,
    {
      isPaused: () => paused || document.hidden || finished,
      liveSpeed: () => rate,
      takePendingOrders: () => {
        const human = input.takePendingOrders();
        if (human.length) ack.onOrders(world, human);
        return [...human, ...bot.onTick(world)];
      },
      onTick: () => {
        result.fold(world);
        sfx.pump(world, performance.now());
      },
      render: draw,
    },
    false,
    3
  );
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !paused && !finished) menu();
  });
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    panel(
      '显卡连接已中断',
      '<p>请等待恢复。若画面持续黑屏，请重新加载。</p><button id="restart">重新加载</button>'
    );
    on('restart', () => location.reload());
  });
  canvas.addEventListener('webglcontextrestored', menu);
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) loop.stop();
  });
  if (location.hostname === '127.0.0.1') Object.assign(window, { probe: { world, input, renderer, bot } });
}

async function controls(w: World, input: InputController) {
  const player = w.game.players[0]!,
    type = (n: number) => w.types.nameOf(n) ?? '';
  const catalog = ['NAPOWR', 'NAREFN', 'NAHAND', 'NAWEAP', 'NARADR', 'NALASR', 'E2', 'HARV', 'HTNK'];
  const mini = el('mini').querySelector('canvas')!;
  const mobile = () => innerWidth < 1080;
  function drawer(open: boolean) {
    show('shade', open && mobile());
    show('produce', open || !mobile());
  }
  function clear() {
    input.boxArmed = false;
    input.cancelPlacement();
  }
  const showBuild = () => {
    clear();
    drawer(true);
  };
  const close = () => drawer(false);
  const place = (key: string) => {
    close();
    input.preview(key);
    notify('点选基地附近的绿色地块，再确认建造。');
  };
  const cells = new Map<
    string,
    { button: HTMLButtonElement; caption: HTMLElement; progress: HTMLElement; last: string }
  >();
  let ready = '',
    mcv = -1,
    combat = 0;
  function details(k: string, owned = ownedBuildingTypes(w, 0)) {
    const kind = queueKindForType(w.rules, k)!;
    const q = player.production[kind]!.items;
    const head = q[0],
      first = head && type(head.typeId) === k ? head : undefined;
    const def = w.rules.buildings.get(k) ?? w.rules.units.get(k)!;
    const missing = def.prerequisites.find((term) => !term.some((n) => owned.has(n)))?.[0];
    const need = missing
      ? '需' + names[missing]
      : factoriesForQueue(w, 0, kind).length
      ? ''
      : kind === QueueKind.Infantry
      ? '需步兵营'
      : kind === QueueKind.Vehicle
      ? '需战车工厂'
      : '需展开基地';
    const done = first?.state === ProductionItemState.Ready;
    const pct = first ? buildProgressPct(first.charged, first.ticksRemaining) : 0;
    const n = q.reduce((sum, it) => sum + Number(type(it.typeId) === k), 0);
    let why = need;
    if (head && w.rules.buildings.has(k)) why = first ? '建造中' : '队列忙';
    if (q.length >= 30) why = '已满';
    return { kind, first, n, ready: done, pct, cost: def.cost, why: done ? '' : why };
  }
  function selectCard(k: string, mode: 'buy' | 'cancel') {
    const d = details(k);
    const desc = el('description');
    desc.textContent = hints[k]!;
    if (mode === 'cancel') {
      if (d.n > 0) {
        input.cancelProduction(d.kind, k);
        desc.textContent = '已撤销一项 · ' + names[k];
      }
      return;
    }
    if (d.ready) {
      place(k);
      return;
    }
    if (d.why) {
      desc.textContent = d.why + ' · ' + hints[k];
      return;
    }
    input.startProduction(k);
    if (w.rules.buildings.has(k) && mobile()) {
      close();
      notify(names[k] + '已开工，完成后点「放置」。');
    }
  }
  await Promise.all(
    catalog.map(async (k) => {
      const b = document.createElement('button');
      b.dataset.id = k;
      b.innerHTML = '<img alt=""><b>' + names[k] + '</b><small></small><i></i>';
      el('cards').appendChild(b);
      b.querySelector('img')!.src = await resource('cameo/' + k);
      cells.set(k, {
        button: b,
        caption: b.querySelector('small')!,
        progress: b.querySelector('i')!,
        last: '',
      });
      let timer = 0,
        held = false;
      b.onpointerdown = (e) => {
        if (e.button !== 0) return;
        held = false;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          held = true;
          selectCard(k, 'cancel');
        }, 520);
      };
      b.onpointerup = b.onpointercancel = b.onpointerleave = () => window.clearTimeout(timer);
      b.oncontextmenu = (e) => {
        e.preventDefault();
        if (!held && e.button === 2 && e.pointerType !== 'touch') selectCard(k, 'cancel');
      };
      b.onclick = () => {
        if (!held) selectCard(k, 'buy');
        held = false;
      };
    })
  );
  on('speed', () => {
    rate = rate === 3 ? 1 : rate + 1;
    btn('speed').textContent = rate + '×';
  });
  on('no', () => input.cancelPlacement());
  on('yes', () => input.confirm());
  on('build', showBuild);
  on('close', close);
  on('shade', close);
  input.onFocusTab = showBuild;
  on('box', () => {
    const was = input.boxArmed;
    clear();
    input.boxArmed = !was;
    if (!was) notify('在地图上拖出矩形，松手完成框选。');
  });
  on('homebase', () => {
    input.centerOnBase();
  });
  on('all', () => {
    clear();
    input.selectArmy();
    notify(
      input.selected.size ? '已选中 ' + input.selected.size + ' 个作战单位' : '先生产步枪兵或重型坦克。'
    );
  });
  on('attack', () => {
    if (!input.selected.size) input.selectArmy();
    if (!input.selected.size) {
      notify('请先选择作战部队。');
      return;
    }
    input.armAdvance();
    if (input.advancing) notify('点选进攻位置，部队沿途自动迎战。');
  });
  on('stop', () => {
    clear();
    input.halt();
    notify('已取消当前命令');
  });
  on('pause', () => {
    close();
    menu();
  });
  on('issue', () => {
    if (ready) place(ready);
    else if (mcv >= 0) {
      input.selected.clear();
      input.selected.add(mcv);
      input.deploySelected();
    } else showBuild();
  });
  on('teams', () => {
    const rows = () =>
      [1, 2, 3]
        .map((i) => {
          const n = input.groups[i]!.filter((id) => w.entities.get(id)).length;
          return (
            '<div class="squad"><span>第 ' +
            i +
            ' 队 · ' +
            n +
            '</span><button id="set' +
            i +
            '">编入</button><button id="get' +
            i +
            '" ' +
            (n ? '' : 'disabled') +
            '>召回</button></div>'
          );
        })
        .join('');
    function teamPanel(msg: string) {
      panel('快速编队', '<p>' + msg + '</p>' + rows());
      for (const n of [1, 2, 3]) {
        on('set' + n, () => {
          if (!input.selected.size) return teamPanel('请先选择部队。');
          input.assignGroup(n);
          teamPanel('已编入第 ' + n + ' 队。');
        });
        on('get' + n, () => {
          input.selectGroup(n, 1000);
          input.selectGroup(n, 1050);
          pause(false);
        });
      }
    }
    teamPanel('已选中 ' + input.selected.size + ' 个目标。召回时镜头会跟随编队。');
  });
  let seen = 0;
  const local = new Set<number>();
  function refresh() {
    const power = player.power,
      owned = ownedBuildingTypes(w, 0),
      funds = w.players[0]!.credits;
    el('cash').textContent = '$ ' + funds.toLocaleString('en-US');
    el('power').textContent = 'ϟ ' + power.drained + ' / ' + power.produced;
    el('power').classList.toggle('warning', power.isLowPower);
    el('timer').textContent = formatDuration(w.tick);
    const radar = mini.classList.contains('offline')
      ? '建雷达站解锁'
      : mini.classList.contains('unpowered')
      ? '电力不足'
      : '';
    el('radar').textContent = radar;
    show('radar', !!radar);
    mcv = -1;
    combat = 0;
    let first = '',
      health = '',
      harvest = 0;
    for (const e of w.entities.valuesInOrder()) {
      if (e.owner !== 0) continue;
      local.add(e.id);
      const name = type(e.typeId);
      if (name === 'SMCV') mcv = e.id;
      if (name === 'HTNK' || name === 'E2') combat++;
      if (name === 'HARV') harvest++;
      if (input.selected.has(e.id) && !first) {
        first = name;
        health = e.hp + ' HP';
      }
    }
    const ev = w.events,
      drop = eventsDroppedOf(w);
    const newEvents = filterFeedEvents(ev.slice(resumeScanIndex(seen, ev.length, drop)), 0, 5, local);
    seen = drop + ev.length;
    for (const v of newEvents) {
      if (v.kind === 'BuildingDestroyed') notify('我方建筑被摧毁！');
      if (v.kind === 'UnitKilled') notify('我方部队遭受损失');
      if (v.kind === 'ProductionPaused') notify('资金不足，生产暂停');
      if (v.kind.includes('Rejected')) notify('指令未执行，请调整位置或检查生产条件');
    }
    let running = '',
      percent = 0;
    ready = '';
    for (const k of catalog) {
      const d = details(k, owned);
      const cell = cells.get(k)!;
      if (!ready && d.ready) ready = k;
      if (!running && d.first && !d.ready) {
        running = k;
        percent = d.pct;
      }
      const status = d.ready
        ? '放置'
        : d.first
        ? d.pct + '%' + (d.n > 1 ? ' ×' + d.n : '')
        : d.n
        ? '排队 ×' + d.n
        : d.why || '$ ' + d.cost;
      if (status !== cell.last) {
        cell.last = status;
        cell.caption.textContent = status;
        cell.button.classList.toggle('locked', !!d.why && !d.first);
        cell.button.classList.toggle('ready', d.ready);
        cell.progress.style.width = d.pct + '%';
      }
      cell.button.disabled = !!input.placement;
    }
    const unitLabel =
      input.selected.size > 1
        ? '已选 ' + input.selected.size + ' 个单位'
        : first
        ? names[first] + ' · ' + health
        : '部队 ' + combat + '　矿车 ' + harvest;
    el('info').textContent = input.boxArmed ? '拖动框选部队' : input.advancing ? '点选进攻地点' : unitLabel;
    el('box').classList.toggle('lit', input.boxArmed);
    el('attack').classList.toggle('lit', input.advancing);
    let hint =
      mcv >= 0
        ? '展开基地车，开始建设'
        : !owned.has('NAPOWR')
        ? '建造发电站'
        : !owned.has('NAREFN')
        ? '建造精炼厂开始采矿'
        : !owned.has('NAHAND')
        ? '建兵营，训练步兵'
        : !owned.has('NAWEAP')
        ? '建战车工厂，生产坦克'
        : '向地图下方进攻蓝方基地';
    if (power.isLowPower) hint = '电力不足，请补建发电站';
    if (mcv < 0 && !owned.has('NACNST')) hint = '建造中心失守，利用剩余兵力反击';
    if (ready) hint = names[ready] + '已就绪';
    el('brief').textContent = hint;
    if (performance.now() > toastUntil) show('toast', false);
    const p = input.placement;
    show('placing', !!p);
    show('bars', !p);
    show('info', !p);
    show('issue', !p && !!(ready || mcv >= 0 || running));
    const it = btn('issue');
    it.disabled = !!running && !ready && mcv < 0;
    it.textContent = ready
      ? '放置' + names[ready]
      : mcv >= 0
      ? '展开基地'
      : running
      ? names[running] + ' ' + percent + '%'
      : '';
    it.style.setProperty('--pct', it.disabled ? percent + '%' : '0%');
    if (p) {
      btn('yes').disabled = !p.ok;
      el('placing').querySelector('div')!.textContent = p.ok
        ? names[p.typeName] + ' · 可建造'
        : '请靠近基地，避开障碍';
    }
  }
  close();
  window.addEventListener('resize', close);
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.repeat || w.game.global.matchOver) return;
      if (paused) {
        if (e.key === 'Escape') pause(false);
        e.stopImmediatePropagation();
        return;
      }
      if (e.key === 'Escape' && !input.placement && !input.advancing) {
        if (mobile() && !el('produce').hidden) close();
        else if (input.boxArmed) clear();
        else menu();
      } else if (e.key === '?') {
        guide();
        e.stopImmediatePropagation();
      }
    },
    true
  );
  return refresh;
}
init();

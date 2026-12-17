import fs from 'node:fs';
import { pwaHead, ensureViewportCover } from './src/pwa-head.mjs';
import { readTemplate } from './src/read-template.mjs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
let html = readTemplate(path.join(ROOT, 'tools', 'design', 'wolf-sheep-reference.html'));
const online = readTemplate(path.join(ROOT, 'tools', 'src', 'wolf-sheep-online.js'));

function must(old, neu) {
  if (!html.includes(old)) throw new Error('wolf-sheep pattern missing: ' + old.slice(0, 80));
  html = html.split(old).join(neu);
}

must('<title>狼羊棋 · Gridfall</title>',
  '<title>狼羊棋 · Gridfall</title><link rel="canonical" href="../../wolf-sheep" />');

must('<select id="mode"><option value="ai" selected>人机对战</option><option value="pvp">本地双人</option></select>',
  '<select id="mode"><option value="ai" selected>人机对战</option><option value="pvp">本地双人</option><option value="online">联机对战</option></select>');

const onlineCard = `<div class="online-card hidden" id="onlineCard">
<div class="online-title">联机房间</div>
<div class="w-room-row"><button class="ctl" id="wCreate" type="button">创建房间</button></div>
<div class="w-room-row">
<input id="wCode" maxlength="6" placeholder="输入 6 位房间码" autocomplete="off" spellcheck="false">
<button class="ctl" id="wJoin" type="button">加入</button>
</div>
<div class="w-room-info hidden" id="wRoomInfo"><span>房间码</span><b id="wRoomCode">------</b><button class="w-mini" id="wCopy" type="button">复制</button><button class="w-mini" id="wInvite" type="button">邀请链接</button></div>
<div class="w-status" id="wStatus">未连接</div>
<div class="w-sub" id="wSub">创建房间，或输入房间码加入。房主默认执狼先行。</div>
<div class="w-meta">你执 <b id="wSide">—</b> · 身份 <b id="wIdentity">—</b></div>
<div class="w-actions">
<button class="ctl sec" id="wSwap" type="button" disabled>申请换方</button>
<button class="ctl ghost" id="wResign" type="button" disabled>认输</button>
<button class="ctl" id="wRematch" type="button" disabled>再来一局</button>
<button class="ctl ghost" id="wLeave" type="button" disabled>离开</button>
</div>
</div>
`;
must('<p class="tip">', onlineCard + '<p class="tip">');

const css = `
.hidden{display:none !important}
.gf-hall{display:inline-flex;align-items:center;gap:4px;min-height:34px;text-decoration:none;font:700 13px/1 "Noto Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif;white-space:nowrap;transition:transform .15s ease,filter .15s ease;box-sizing:border-box;position:fixed;right:16px;top:16px;z-index:2147483647;background:#63E63A;color:#0B1220;border:2px solid #000;border-radius:10px;padding:8px 12px;box-shadow:3px 3px 0 #000;font-weight:800}
.gf-hall:hover{filter:brightness(1.05);transform:translateY(-1px)}
@media (max-width:560px){.gf-hall{right:8px;top:8px;padding:6px 9px;font-size:12px;min-height:30px}}
.online-card{margin-top:12px;width:min(460px,92vw);background:#FFF9EA;color:#0B1220;border:2px solid #000;box-shadow:4px 4px 0 #000;border-radius:14px;padding:14px;text-align:left}
.online-title{font-size:12px;font-weight:800;letter-spacing:.12em;color:#2E7D4F;margin-bottom:10px}
.w-room-row{display:flex;gap:8px;margin-bottom:8px}
.w-room-row .ctl{flex:0 0 auto}
#wCode{flex:1;min-width:0;height:40px;border:2px solid #000;border-radius:10px;background:#fff;color:#0B1220;padding:0 10px;font:inherit;font-size:14px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;outline:none;box-shadow:3px 3px 0 #000}
#wCode:focus{border-color:#2E7D4F}
#wCode::placeholder{letter-spacing:.02em;text-transform:none;color:#8A93A6;font-weight:400}
.w-room-info{display:flex;align-items:center;gap:8px;padding:8px 10px;border:2px dashed #2E7D4F;border-radius:10px;margin-bottom:8px;font-size:12px;color:#444;flex-wrap:wrap}
.w-room-info b{font-family:ui-monospace,Consolas,monospace;font-size:18px;letter-spacing:.16em;color:#0B1220}
.w-mini{margin-left:auto;background:#fff;border:2px solid #000;color:#0B1220;border-radius:8px;padding:4px 9px;font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;box-shadow:2px 2px 0 #000}
.w-mini + .w-mini{margin-left:0}
.w-status{font-size:15px;font-weight:800;margin-top:4px;line-height:1.5}
.w-sub{font-size:12.5px;color:#555;line-height:1.6;margin-top:4px;min-height:18px}
.w-meta{font-size:12.5px;color:#444;margin-top:8px}
.w-meta b{color:#0B1220}
.w-actions{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}
.w-actions .ctl{flex:1 1 44%;font-size:13px;padding:8px 6px}
.w-swap-row{display:flex;gap:8px;margin-top:8px}
.w-swap-row .ctl{font-size:13px;padding:7px 14px}
`;
must('</style>', css + '</style>');
must('<body>', '<body>\n<a class="gf-hall" href="../../index.html" title="返回 Gridfall 首页">← 首页</a>');
must('</body>', `<script>\n${online}\n</script>\n</body>`);

html = ensureViewportCover(html).replace('</head>', pwaHead('../../', 'wolf-sheep') + '</head>');

fs.mkdirSync(path.join(ROOT, 'games', 'wolf-sheep'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'games', 'wolf-sheep', 'index.html'), html, 'utf8');
console.log('built games/wolf-sheep/index.html', Buffer.byteLength(html), 'bytes');

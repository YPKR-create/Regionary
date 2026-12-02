// 리저너리 · Regionary (YouPlace 복원 도우미) — 그리핑 선을 찾아 주변 픽셀로 메운 결과를 지도 위에 겹쳐 보여줍니다.
// 이 스크립트는 캔버스에 아무것도 칠하지 않습니다. 칠하는 건 사람이 직접 합니다.
(() => {
  "use strict";
  if (window.__ypRestoreLoaded) return;
  window.__ypRestoreLoaded = true;

  /* ---------- 좌표 (사이트 코드와 같은 웹 메르카토르 격자) ---------- */
  const WORLD = 256 * 2 ** 14;   // 세계 전체 가로·세로 칸 수
  const TILE = 1024;             // 타일 한 장의 칸 수
  const MAX_SIDE = 2048;         // 직접 고르는 구역의 최대 변 (메우기 계산이 무거워서)
  const GUIDE_MAX = 4096;        // 도안 비교의 최대 변 (메우기 없이 비교만 해서 더 크게 허용)
  const TILE_TTL = 30000;        // 받은 타일을 다시 쓰는 시간(ms). '다시 불러오기'는 항상 새로 받는다
  const tileUrl = (x, y) => `https://backend.youplace.live/tile/px/${x}/${y}?v=${Date.now()}&res=${TILE}`;

  function lngLatToPx(lng, lat) {
    lat = Math.max(-85.05112878, Math.min(85.05112878, lat));
    const x = ((((lng + 180) % 360) + 360) % 360) / 360 * WORLD;
    const s = Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
    const y = WORLD / 2 - (WORLD * s) / (2 * Math.PI);
    return { x, y };
  }
  function pxToLngLat(x, y) {
    const lng = (x * 360) / WORLD - 180;
    const l = ((WORLD / 2 - y) * 2 * Math.PI) / WORLD;
    const lat = ((2 * Math.atan(Math.exp(l)) - Math.PI / 2) * 180) / Math.PI;
    return { lng, lat };
  }
  const hex = (r, g, b) => "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");

  /* ---------- 지도 찾기 (React 내부에 있는 maplibre 지도 객체) ---------- */
  function findMap() {
    const el = document.querySelector(".maplibregl-map");
    if (!el) return null;
    const seen = new Set();
    const isMap = (o) => o && typeof o === "object" && typeof o.getCenter === "function" && typeof o.project === "function" && typeof o.unproject === "function";
    const scan = (o, d) => {
      if (!o || typeof o !== "object" || d > 4 || seen.has(o)) return null;
      seen.add(o);
      if (isMap(o)) return o;
      for (const k of Object.keys(o)) {
        if (k === "return" || k === "child" || k === "sibling" || k === "alternate" || k === "_owner") continue;
        let v; try { v = o[k]; } catch { continue; }
        const r = scan(v, d + 1);
        if (r) return r;
      }
      return null;
    };
    let node = el;
    for (let up = 0; up < 6 && node; up++, node = node.parentElement) {
      const fk = Object.keys(node).find((k) => k.startsWith("__reactFiber"));
      let f = fk && node[fk];
      for (let i = 0; f && i < 40; i++, f = f.return) {
        for (const part of [f.memoizedState, f.memoizedProps, f.stateNode]) {
          const r = scan(part, 0);
          if (r) return r;
        }
      }
    }
    return null;
  }

  /* ---------- 상태 ---------- */
  let map = null;
  let region = null;      // {x0,y0,w,h,orig,maskColor,mask,restored,changed}
  let lineColors = [];    // [[r,g,b]]
  const addSet = new Set(), removeSet = new Set();
  const st = { tol: 0, thin: true, view: "changed", opacity: 0.85, brush: 1, mode: "idle", fill: "patch", fmt: "you", src: "manual" };
  let guide = null;       // 띄운 도안 {id,name,w,h,x0,y0,gd(RGBA, 투명=알파0)}

  /* ---------- 화면 문장 (한국어 / English) ----------
     처음엔 브라우저 언어를 따르고(한국어면 ko, 그 밖은 en), 패널의 KO / EN 버튼으로 고르면 그 언어를 기억한다. */
  const LANG_KEY = "regionary-lang";
  const N = (v) => Number(v).toLocaleString("en-US");
  const L = {
    ko: {
      title: "리저너리 · Regionary", min: "접기", close: "닫기 · 툴바의 리저너리 아이콘으로 다시 열어요", langTitle: "언어 바꾸기 · Change language",
      mapFinding: "지도 찾는 중…", mapOk: "지도 연결됨", mapBad: "지도를 못 찾았어요", mapBadMsg: "캔버스 화면에 들어간 뒤 페이지를 새로고침해 보세요.", noMap: "아직 지도를 찾지 못했어요.",
      secArea: "구역", srcManual: "직접 고르기", srcGuide: "띄운 도안과 비교", bSelect: "구역 고르기", bReload: "다시 불러오기",
      regDefault: (v) => `지도에서 그리핑된 곳을 끌어서 네모로 고르세요. 한 변 최대 ${v.max}칸.`,
      size: (v) => `${v.w}×${v.h}칸`,
      origin: (v) => `왼쪽 위: 타일 (${v.tx}, ${v.ty}) 픽셀 (${v.lx}, ${v.ly})\n전체 좌표: (${v.x}, ${v.y})`,
      resizeOk: " (놓으면 다시 불러와요)", resizeBig: (v) => ` (너무 커요, 한 변 ${v.max}칸까지)`, handle: "끌어서 구역 크기 조절",
      bGuide: "띄운 도안 불러오기", gDesc: "사이트에서 지금 띄워 둔 도안을 읽어 와, 그 자리의 캔버스와 칸마다 비교해요. 파일을 고를 필요는 없어요.",
      gInfo: (v) => `${v.w}×${v.h}칸 · 타일 (${v.tX}, ${v.tY}) 픽셀 (${v.lX}, ${v.lY})`, untitled: "이름 없는 도안",
      note_none: () => "사이트에 띄운 도안이 없어요. 사이트에서 도안을 먼저 띄운 뒤 다시 눌러 주세요.",
      note_nopos: (v) => `띄운 도안${v.name ? `("${v.name}")` : ""}에 위치가 없어요. 사이트에서 도안 위치를 먼저 지정한 뒤 다시 눌러 주세요.`,
      note_big: (v) => `띄운 도안${v.name ? `("${v.name}")` : ""}이 너무 커요 (${v.w}×${v.h}칸). 도안 비교는 한 변 ${v.max}칸까지 돼요.`,
      note_old: (v) => `띄운 도안${v.name ? `("${v.name}")` : ""}이 예전 형식(색 번호)으로 남아 있어 읽지 못했어요. 사이트에서 도안을 다시 띄운 뒤 눌러 주세요.`,
      note_bad: (v) => `띄운 도안${v.name ? `("${v.name}")` : ""}의 칸 정보를 읽지 못했어요. 사이트에서 도안을 다시 띄운 뒤 눌러 주세요.`,
      secResult: "비교 결과", gEmpty: "도안을 불러오면 여기에 결과가 나와요.", gDiffer: "도안과 달라요", count: (v) => `${N(v.n)}칸`,
      gPct: (v) => `도안에서 색이 있는 ${N(v.colored)}칸 중 ${v.pct}예요.`, gLess: "0.01% 미만", gSame: "도안과 똑같아요.",
      gTransp: " 투명한 칸은 비교하지 않아요.", gBefore: (v) => `\n붓으로 다듬기 전에는 ${N(v.n)}칸이었어요.`,
      secLine: "선 색", bPick: "선 색 집기", pickHint: "선을 클릭하면 색이 잡혀요", noColors: "아직 고른 색이 없어요.", chipRemove: "빼기",
      tol: "허용 범위", thin: "가는 선만 (같은 색 덩어리는 제외)",
      secAdjust: "다듬기", fill: "메우기", fill_patch: "베끼기", fill_blend: "섞기", fill_majority: "다수결", fillDefault: " (기본)",
      fillDesc_patch: "주변에서 무늬가 가장 비슷한 칸을 찾아 그 색을 그대로 가져와요. 대부분의 그림에서 가장 자연스럽지만, 비슷한 무늬가 근처에 없으면 엉뚱한 조각이 들어갈 수 있어요.",
      fillDesc_blend: "둘레 색을 섞어 중간색으로 채워요. 매끈한 그림의 가는 선에 좋지만, 굵은 선과 얼룩은 뿌옇게 번지고 디더링과 선화는 흐려져요.",
      fillDesc_majority: "둘레에서 가장 많은 색으로 채워요. 셀 채색이나 작은 도트 그림에 깔끔하지만, 디더링 무늬는 뭉개지고 굵은 선 안쪽은 색이 끌려 들어가요.",
      bAdd: "붓: 더하기", bRemove: "붓: 빼기", brush: "붓 크기", brushVal: (v) => `${v.n}칸`, bClearEdits: "붓 자국 지우기", gBrushHint: "고치고 싶지 않은 칸은 \"빼기\"로 덜어 내요.",
      secView: "보기", vOff: "끄기", vFix: "고칠 칸", vDiff: "다른 칸", vRestored: "복원본", vMask: "선 표시", vGuide: "도안 전체", opacity: "투명도",
      secSave: "저장", fmtYou: ".you 도안", fmtPng: "PNG 그림", bSaveFull: "복원본 저장", bSaveFix: "고칠 칸만 저장", bSaveDiff: "다른 칸만 저장",
      bigWarn: "구역이 1000칸 이상이에요. 파일이 크고 사이트에서 불러올 때 오래 걸리며, 컴퓨터가 버벅일 수 있어요.",
      foot: "캔버스에 칠하지 않아요. 결과를 보고 직접 칠하세요. Esc로 고르기·집기·붓을 멈춰요.",
      stat: (v) => `선으로 잡힌 칸: ${N(v.lines)}\n고칠 칸: ${N(v.changed)}\n메우기: ${v.fill}` + (v.unfilled ? `\n채우지 못한 칸: ${N(v.unfilled)} (둘레가 전부 선이에요)` : ""),
      hoverBase: (v) => `전체 (${v.gx}, ${v.gy}) · 타일 (${v.tx}, ${v.ty}) 픽셀 (${v.lx}, ${v.ly})`, empty: "빈 칸",
      hNow: (v) => `지금 ${v.o}`, hPaint: (v) => ` → 칠할 색 ${v.c}`, hKeep: " (그대로)", hGuide: (v) => ` → 도안 색 ${v.c}`, hSame: " (도안과 같아요)",
      hTransp: " (도안에서 투명한 칸)", hRemoved: (v) => ` · 도안 ${v.c} (붓으로 뺀 칸)`,
      loading: "타일을 불러오는 중…", loadFail: (v) => `타일을 불러오지 못했어요. 잠시 뒤 '다시 불러오기'를 눌러 주세요. (${v.e})`,
      loaded: "불러왔어요.", loadedPick: "불러왔어요. 이제 '선 색 집기'로 그리핑 선을 클릭하세요.",
      reading: "도안을 읽는 중…", readFail: (v) => `도안을 읽지 못했어요. (${v.e})`, compared: "비교했어요.", fresh: " (새로 받은 타일)",
      tooSmall: "구역이 너무 작아요. 끌어서 네모를 그려 주세요.", tooBig: (v) => `구역이 너무 커요 (${v.w}×${v.h}칸). 한 변이 ${v.max}칸 이하가 되게 골라 주세요.`,
      clickInside: "고른 구역 안을 클릭해 주세요.", clickEmpty: "빈 칸이에요. 선 위를 클릭해 주세요.",
      filling: "메우는 중…", making: "도안 파일을 만드는 중…", saved: (v) => `저장했어요: ${v.name}`,
    },
    en: {
      title: "Regionary · 리저너리", min: "Minimize", close: "Close. Open again with the Regionary icon in the toolbar.", langTitle: "언어 바꾸기 · Change language",
      mapFinding: "Looking for the map…", mapOk: "Map connected", mapBad: "Map not found", mapBadMsg: "Open the canvas page, then refresh this page.", noMap: "The map isn't found yet.",
      secArea: "Area", srcManual: "Pick area", srcGuide: "Compare guide", bSelect: "Draw area", bReload: "Reload",
      regDefault: (v) => `Drag on the map to draw a box around the griefed spot. Up to ${v.max} px per side.`,
      size: (v) => `${v.w}×${v.h} px`,
      origin: (v) => `Top left: Tile (${v.tx}, ${v.ty}) Pixel (${v.lx}, ${v.ly})\nGlobal: (${v.x}, ${v.y})`,
      resizeOk: " (release to reload)", resizeBig: (v) => ` (too big, up to ${v.max} per side)`, handle: "Drag to resize the area",
      bGuide: "Load guide from site", gDesc: "Reads the guide you have open on the site and compares it with the canvas pixel by pixel. You don't need to choose a file.",
      gInfo: (v) => `${v.w}×${v.h} px · Tile (${v.tX}, ${v.tY}) Pixel (${v.lX}, ${v.lY})`, untitled: "Untitled guide",
      note_none: () => "No guide is open on the site. Open a guide on the site first, then press this again.",
      note_nopos: (v) => `The open guide${v.name ? ` ("${v.name}")` : ""} has no position. Set its position on the site first, then press this again.`,
      note_big: (v) => `The open guide${v.name ? ` ("${v.name}")` : ""} is too big (${v.w}×${v.h} px). Guide compare works up to ${v.max} px per side.`,
      note_old: (v) => `The open guide${v.name ? ` ("${v.name}")` : ""} is in the old format (color numbers), so it can't be read. Open the guide on the site again, then press this.`,
      note_bad: (v) => `Couldn't read the pixels of the open guide${v.name ? ` ("${v.name}")` : ""}. Open the guide on the site again, then press this.`,
      secResult: "Result", gEmpty: "Load a guide to see the result here.", gDiffer: "differ from the guide", count: (v) => `${N(v.n)} px`,
      gPct: (v) => `That is ${v.pct} of the ${N(v.colored)} colored pixels in the guide.`, gLess: "less than 0.01%", gSame: "Same as the guide.",
      gTransp: " Transparent pixels are not compared.", gBefore: (v) => `\nBefore brushing, it was ${N(v.n)} px.`,
      secLine: "Line color", bPick: "Pick line color", pickHint: "Click a line to pick its color.", noColors: "No colors picked yet.", chipRemove: "Remove",
      tol: "Tolerance", thin: "Thin lines only (skip solid blocks)",
      secAdjust: "Adjust", fill: "Fill", fill_patch: "Copy", fill_blend: "Blend", fill_majority: "Majority", fillDefault: " (default)",
      fillDesc_patch: "Finds the nearby pixel with the most similar pattern and copies its color. Looks the most natural on most art, but if no similar pattern is nearby, a wrong piece can appear.",
      fillDesc_blend: "Mixes the colors around the line. Good for thin lines on smooth art, but thick lines and stains get blurry, and dithering and line art become soft.",
      fillDesc_majority: "Uses the most common color around the line. Clean on flat colors and small pixel art, but dithering gets lost and thick lines can pull in the wrong color.",
      bAdd: "Brush: add", bRemove: "Brush: remove", brush: "Brush size", brushVal: (v) => `${v.n} px`, bClearEdits: "Clear brush marks", gBrushHint: "Use \"Brush: remove\" on pixels you want to leave alone.",
      secView: "View", vOff: "Off", vFix: "To fix", vDiff: "Different", vRestored: "Restored", vMask: "Lines", vGuide: "Whole guide", opacity: "Opacity",
      secSave: "Save", fmtYou: ".you guide", fmtPng: "PNG image", bSaveFull: "Save restored", bSaveFix: "Save fixes only", bSaveDiff: "Save differences only",
      bigWarn: "This area is 1000 px or more on a side. The file will be big, it will load slowly on the site, and your computer may lag.",
      foot: "This never paints the canvas. Check the result and paint it yourself. Press Esc to stop drawing, picking or brushing.",
      stat: (v) => `Line pixels: ${N(v.lines)}\nTo fix: ${N(v.changed)}\nFill: ${v.fill}` + (v.unfilled ? `\nNot filled: ${N(v.unfilled)} (surrounded by lines)` : ""),
      hoverBase: (v) => `Global (${v.gx}, ${v.gy}) · Tile (${v.tx}, ${v.ty}) Pixel (${v.lx}, ${v.ly})`, empty: "empty",
      hNow: (v) => `Now ${v.o}`, hPaint: (v) => ` → paint ${v.c}`, hKeep: " (no change)", hGuide: (v) => ` → guide ${v.c}`, hSame: " (same as guide)",
      hTransp: " (transparent in guide)", hRemoved: (v) => ` · guide ${v.c} (removed with brush)`,
      loading: "Loading tiles…", loadFail: (v) => `Couldn't load tiles. Press "Reload" in a moment. (${v.e})`,
      loaded: "Loaded.", loadedPick: "Loaded. Now press \"Pick line color\" and click a griefing line.",
      reading: "Reading the guide…", readFail: (v) => `Couldn't read the guide. (${v.e})`, compared: "Compared.", fresh: " (fresh tiles)",
      tooSmall: "The area is too small. Drag to draw a box.", tooBig: (v) => `The area is too big (${v.w}×${v.h} px). Make each side ${v.max} px or less.`,
      clickInside: "Click inside the selected area.", clickEmpty: "That pixel is empty. Click on a line.",
      filling: "Filling…", making: "Making the guide file…", saved: (v) => `Saved: ${v.name}`,
    },
  };
  let lang = (() => {
    try { const v = localStorage.getItem(LANG_KEY); if (v === "ko" || v === "en") return v; } catch (e) {}
    return /^ko\b/i.test(navigator.language || "") ? "ko" : "en";
  })();
  const t = (k, v) => { const s = (L[lang][k] !== undefined ? L[lang][k] : L.ko[k]); return typeof s === "function" ? s(v || {}) : (s === undefined ? k : s); };

  /* ---------- 패널 UI ---------- */
  const host = document.createElement("div");
  // 사이트 층 높이: 지도 위 버튼 1000, 서랍 메뉴 1200, 팝업·메뉴 1300 (MUI 기본값)
  // 패널은 지도 버튼보다 위, 사이트 메뉴·팝업보다 아래에 둔다
  host.style.cssText = "position:fixed;top:96px;right:16px;z-index:1100;";
  const root = host.attachShadow({ mode: "open" });
  // 글꼴 (IBM Plex Sans KR, 작은 표시는 Silkscreen)
  // 배경 선: 사용자 그림 16×34칸. 위 13줄은 카드 위에, 아래 16줄은 카드 바닥에 붙여 가운데 빈 줄만 늘어나게 함
  const ART_TOP = `<svg class="art top" width="300" height="243.75" viewBox="0 0 300 243.75" shape-rendering="crispEdges" aria-hidden="true"><rect x="93.75" y="0.00" width="18.75" height="18.75" fill="#FF0000"/><rect x="131.25" y="0.00" width="18.75" height="18.75" fill="#FF0000"/><rect x="187.50" y="0.00" width="18.75" height="18.75" fill="#FFA800"/><rect x="225.00" y="0.00" width="18.75" height="18.75" fill="#FFA800"/><rect x="93.75" y="18.75" width="18.75" height="18.75" fill="#FF0000"/><rect x="131.25" y="18.75" width="18.75" height="18.75" fill="#FF0000"/><rect x="187.50" y="18.75" width="18.75" height="18.75" fill="#FFA800"/><rect x="225.00" y="18.75" width="18.75" height="18.75" fill="#FFA800"/><rect x="0.00" y="37.50" width="150.00" height="18.75" fill="#FF0000"/><rect x="187.50" y="37.50" width="18.75" height="18.75" fill="#FFA800"/><rect x="225.00" y="37.50" width="18.75" height="18.75" fill="#FFA800"/><rect x="93.75" y="56.25" width="18.75" height="18.75" fill="#FF0000"/><rect x="187.50" y="56.25" width="18.75" height="18.75" fill="#FFA800"/><rect x="225.00" y="56.25" width="18.75" height="18.75" fill="#FFA800"/><rect x="0.00" y="75.00" width="112.50" height="18.75" fill="#FF0000"/><rect x="187.50" y="75.00" width="18.75" height="18.75" fill="#FFA800"/><rect x="225.00" y="75.00" width="18.75" height="18.75" fill="#FFA800"/><rect x="187.50" y="93.75" width="18.75" height="18.75" fill="#FFA800"/><rect x="225.00" y="93.75" width="18.75" height="18.75" fill="#FFA800"/><rect x="187.50" y="112.50" width="18.75" height="18.75" fill="#FFA800"/><rect x="225.00" y="112.50" width="18.75" height="18.75" fill="#FFA800"/><rect x="187.50" y="131.25" width="18.75" height="18.75" fill="#FFA800"/><rect x="225.00" y="131.25" width="18.75" height="18.75" fill="#FFA800"/><rect x="187.50" y="150.00" width="18.75" height="18.75" fill="#FFA800"/><rect x="225.00" y="150.00" width="18.75" height="18.75" fill="#FFA800"/><rect x="187.50" y="168.75" width="18.75" height="18.75" fill="#FFA800"/><rect x="225.00" y="168.75" width="18.75" height="18.75" fill="#FFA800"/><rect x="150.00" y="187.50" width="56.25" height="18.75" fill="#FFA800"/><rect x="225.00" y="187.50" width="18.75" height="18.75" fill="#FFA800"/><rect x="225.00" y="206.25" width="18.75" height="18.75" fill="#FFA800"/><rect x="225.00" y="225.00" width="56.25" height="18.75" fill="#FFA800"/></svg>`;
  const ART_BOT = `<svg class="art bot" width="300" height="300.00" viewBox="0 0 300 300.00" shape-rendering="crispEdges" aria-hidden="true"><rect x="0.00" y="0.00" width="56.25" height="18.75" fill="#008F00"/><rect x="37.50" y="18.75" width="18.75" height="18.75" fill="#008F00"/><rect x="37.50" y="37.50" width="18.75" height="18.75" fill="#008F00"/><rect x="37.50" y="56.25" width="18.75" height="18.75" fill="#008F00"/><rect x="0.00" y="75.00" width="93.75" height="18.75" fill="#008F00"/><rect x="37.50" y="93.75" width="18.75" height="18.75" fill="#008F00"/><rect x="75.00" y="93.75" width="18.75" height="18.75" fill="#008F00"/><rect x="37.50" y="112.50" width="18.75" height="18.75" fill="#008F00"/><rect x="75.00" y="112.50" width="18.75" height="18.75" fill="#008F00"/><rect x="37.50" y="131.25" width="18.75" height="18.75" fill="#008F00"/><rect x="75.00" y="131.25" width="18.75" height="18.75" fill="#008F00"/><rect x="37.50" y="150.00" width="18.75" height="18.75" fill="#008F00"/><rect x="75.00" y="150.00" width="18.75" height="18.75" fill="#008F00"/><rect x="37.50" y="168.75" width="18.75" height="18.75" fill="#008F00"/><rect x="75.00" y="168.75" width="18.75" height="18.75" fill="#008F00"/><rect x="37.50" y="187.50" width="18.75" height="18.75" fill="#008F00"/><rect x="75.00" y="187.50" width="18.75" height="18.75" fill="#008F00"/><rect x="168.75" y="187.50" width="131.25" height="18.75" fill="#2516AF"/><rect x="37.50" y="206.25" width="18.75" height="18.75" fill="#008F00"/><rect x="75.00" y="206.25" width="18.75" height="18.75" fill="#008F00"/><rect x="168.75" y="206.25" width="18.75" height="18.75" fill="#2516AF"/><rect x="37.50" y="225.00" width="18.75" height="18.75" fill="#008F00"/><rect x="75.00" y="225.00" width="18.75" height="18.75" fill="#008F00"/><rect x="168.75" y="225.00" width="18.75" height="18.75" fill="#2516AF"/><rect x="37.50" y="243.75" width="18.75" height="18.75" fill="#008F00"/><rect x="75.00" y="243.75" width="18.75" height="18.75" fill="#008F00"/><rect x="112.50" y="243.75" width="187.50" height="18.75" fill="#2516AF"/><rect x="37.50" y="262.50" width="18.75" height="18.75" fill="#008F00"/><rect x="75.00" y="262.50" width="18.75" height="18.75" fill="#008F00"/><rect x="112.50" y="262.50" width="18.75" height="18.75" fill="#2516AF"/><rect x="168.75" y="262.50" width="18.75" height="18.75" fill="#2516AF"/><rect x="37.50" y="281.25" width="18.75" height="18.75" fill="#008F00"/><rect x="75.00" y="281.25" width="18.75" height="18.75" fill="#008F00"/><rect x="112.50" y="281.25" width="18.75" height="18.75" fill="#2516AF"/><rect x="168.75" y="281.25" width="18.75" height="18.75" fill="#2516AF"/></svg>`;
  if (!document.getElementById("yp-restore-fonts")) {
    const fl = document.createElement("link");
    fl.id = "yp-restore-fonts"; fl.rel = "stylesheet";
    fl.href = "https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+KR:wght@400;500;600;700&family=Silkscreen&display=swap";
    (document.head || document.documentElement).appendChild(fl);
  }
  root.innerHTML = `
  <style>
    :host{all:initial}
    *{box-sizing:border-box;font-family:"IBM Plex Sans KR","Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif}
    .px{font-family:Silkscreen,ui-monospace,monospace}
    .p{position:relative;isolation:isolate;overflow:hidden;width:300px;background:#FFFFFF;color:#17181C;border:1px solid #D9D6CF;border-radius:14px;box-shadow:0 8px 24px rgba(23,24,28,.08);font-size:13px;line-height:1.45}
    .art{position:absolute;left:0;z-index:-1;opacity:.16;pointer-events:none}
    .art.top{top:0}
    .art.bot{bottom:0}
    .min .art.bot{display:none}
    .sc{max-height:calc(100vh - 112px);overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:14px}
    .hd{display:flex;align-items:center;gap:12px;cursor:move}
    .logo{display:block;flex:none;width:32px;height:32px;image-rendering:pixelated;border:1px solid #D6D3CC;border-radius:3px}
    .ttl{flex:1;display:flex;flex-direction:column;gap:1px;min-width:0}
    .ttl b{font-size:15px;font-weight:700}
    .ttl span{font-size:12px;color:#565961}
    .ver{font-size:11px;color:#565961}
    .bd{display:flex;flex-direction:column;gap:14px}
    .sec{display:flex;flex-direction:column;gap:8px}
    .t{display:flex;align-items:baseline;gap:6px;font-size:13px;font-weight:600;color:#3A3D44}
    .t .px{font-size:11px;letter-spacing:1px;color:#565961;font-weight:400}
    .row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
    button{font:inherit;font-size:13px;font-weight:600;height:34px;padding:0 12px;border:0;border-radius:10px;background:#ECEAE5;color:#17181C;cursor:pointer}
    button:hover{background:#E2DFD8}
    button.on{background:#0E7A2F;color:#FFFFFF}
    button.on:hover{background:#0A5E24}
    button:disabled{opacity:.45;cursor:not-allowed}
    button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid #0E7A2F;outline-offset:2px}
    .icon{width:30px;height:30px;padding:0;font-size:16px;line-height:30px;border-radius:8px}
    .seg{display:flex;gap:4px;padding:3px;background:#ECEAE5;border-radius:10px}
    .seg button{flex:1;height:30px;padding:0 6px;font-size:12px;border-radius:8px;background:transparent}
    .seg button:hover{background:#E2DFD8}
    .seg button.on{background:#0E7A2F;color:#FFFFFF}
    .sm{font-size:12px;color:#565961}
    .chip{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 4px 0 3px;background:#FFFFFF;border:1px solid #D9D6CF;border-radius:8px;font-size:11px}
    .chip i{display:inline-block;width:18px;height:18px;border-radius:5px;border:1px solid #C9C6BE}
    .chip span{font-family:Silkscreen,ui-monospace,monospace;color:#3A3D44}
    .chip button{height:20px;padding:0 6px;font-size:12px;border-radius:6px}
    input[type=range]{width:110px;accent-color:#0E7A2F}
    input[type=checkbox]{accent-color:#0E7A2F}
    select{font:inherit;font-size:12px;height:32px;background:#FFFFFF;color:#17181C;border:1px solid #D9D6CF;border-radius:8px;padding:0 6px;max-width:268px}
    label{display:inline-flex;align-items:center;gap:6px;color:#3A3D44}
    .hr{height:1px;margin:2px 0;background:#C9C6BE}
    .info{font-size:12px;color:#3A3D44;white-space:pre-wrap;word-break:break-all;font-variant-numeric:tabular-nums}
    .msg{font-size:12px;color:#0E7A2F;min-height:1em}
    .desc{font-size:12px;color:#565961;line-height:1.5;background:#F4F2EE;border-radius:8px;padding:6px 8px}
    .warn{font-size:12px;color:#8F4F00;background:#FFF4DE;border-radius:8px;padding:6px 8px}
    .warn{color:#B3261E}
    .foot{font-size:12px;color:#3A3D44;display:flex;align-items:center;gap:6px}
    .min .bd{display:none}
    .st{display:flex;align-items:center;gap:6px;font-size:12px;color:#565961;margin-top:-4px}
    .st i{width:8px;height:8px;border-radius:4px;background:#C9C6BE;flex:none}
    .st.ok i{background:#0E7A2F}
    .st.bad i{background:#B3261E}
    .info:empty,.msg:empty{display:none}
    [hidden]{display:none!important}
    .p.gmode .m-only{display:none}
    .p:not(.gmode) .g-only{display:none}
    .note{font-size:12px;color:#8F4F00;background:#FFF4DE;border-radius:8px;padding:6px 8px;line-height:1.5}
    .card{display:flex;flex-direction:column;gap:4px;background:#F4F2EE;border-radius:10px;padding:8px 10px}
    .card b{font-size:13px;font-weight:700;word-break:break-all}
    .card .sm{font-variant-numeric:tabular-nums}
    .card button{align-self:flex-start;margin-top:2px}
    .big{display:flex;align-items:baseline;gap:6px}
    .big b{font-size:22px;font-weight:700;color:#0E7A2F;font-variant-numeric:tabular-nums}
    .big span{font-size:13px;color:#3A3D44;font-weight:600}
    button{white-space:nowrap}
    .lang{margin-left:auto;display:inline-flex;gap:2px;padding:2px;background:#ECEAE5;border-radius:7px}
    .lang button{height:20px;padding:0 7px;font-family:Silkscreen,ui-monospace,monospace;font-size:10px;font-weight:400;border-radius:5px;background:transparent;color:#565961}
    .lang button:hover{background:#E2DFD8}
    .lang button.on{background:#0E7A2F;color:#FFFFFF}
  </style>
  <div class="p" id="p">
    ${ART_TOP}${ART_BOT}
    <div class="sc">
    <div class="hd" id="hd">
      <div class="ttl"><b data-t="title"></b><span class="px">v1.8</span></div>
      <button class="icon" id="min" data-tt="min">–</button>
      <button class="icon" id="close" data-tt="close">×</button>
    </div>
    <div class="bd">
      <div class="st"><i id="dot"></i><span id="mapst"></span><span class="lang" id="langs" data-tt="langTitle"><button data-v="ko">KO</button><button data-v="en">EN</button></span></div>
      <div class="sec">
        <div class="t"><span class="px">01</span><span data-t="secArea"></span></div>
        <div class="seg" id="srcs"><button data-v="manual" data-t="srcManual"></button><button data-v="guide" data-t="srcGuide"></button></div>
        <div class="row m-only"><button id="bSelect" data-t="bSelect"></button><button id="bReload" data-t="bReload" disabled></button></div>
        <div class="info m-only" id="regInfo"></div>
        <div class="row g-only" id="gLoadRow"><button id="bGuide" data-t="bGuide"></button></div>
        <div class="desc g-only" id="gDesc" data-t="gDesc"></div>
        <div class="note g-only" id="gNote" hidden></div>
        <div class="card g-only" id="gCard" hidden><b id="gName"></b><span class="sm" id="gInfo"></span><button id="bGuideReload" data-t="bReload"></button></div>
      </div>
      <div class="sec g-only">
        <div class="t"><span class="px">02</span><span data-t="secResult"></span></div>
        <div class="sm" id="gEmpty" data-t="gEmpty"></div>
        <div id="gRes" hidden><div class="big"><b id="gCount"></b><span data-t="gDiffer"></span></div><div class="sm" id="gSub"></div></div>
      </div>
      <div class="sec m-only">
        <div class="t"><span class="px">02</span><span data-t="secLine"></span></div>
        <div class="row"><button id="bPick" data-t="bPick" disabled></button><span class="sm" data-t="pickHint"></span></div>
        <div class="row" id="chips"></div>
        <div class="row"><label><span data-t="tol"></span> <input type="range" id="tol" min="0" max="60" step="1"></label><span class="sm px" id="tolv"></span></div>
        <div class="row"><label><input type="checkbox" id="thin"> <span data-t="thin"></span></label></div>
      </div>
      <div class="sec">
        <div class="t"><span class="px">03</span><span data-t="secAdjust"></span></div>
        <div class="row m-only"><label><span data-t="fill"></span> <select id="fill">
          <option value="patch" id="optPatch"></option>
          <option value="blend" data-t="fill_blend"></option>
          <option value="majority" data-t="fill_majority"></option>
        </select></label></div>
        <div class="desc m-only" id="fillDesc"></div>
        <div class="row"><button id="bAdd" data-t="bAdd" disabled></button><button id="bRemove" data-t="bRemove" disabled></button></div>
        <div class="row"><label><span data-t="brush"></span> <input type="range" id="brush" min="1" max="7" step="1"></label><span class="sm px" id="brushv"></span><button id="bClearEdits" data-t="bClearEdits" disabled></button></div>
        <div class="sm g-only" data-t="gBrushHint"></div>
      </div>
      <div class="sec">
        <div class="t"><span class="px">04</span><span data-t="secView"></span></div>
        <div class="seg" id="views">
          <button data-v="off" data-t="vOff"></button><button data-v="changed" id="vChanged"></button><button class="m-only" data-v="restored" data-t="vRestored"></button><button class="m-only" data-v="mask" data-t="vMask"></button><button class="g-only" data-v="guide" data-t="vGuide"></button>
        </div>
        <div class="row"><label><span data-t="opacity"></span> <input type="range" id="op" min="0.1" max="1" step="0.05"></label></div>
      </div>
      <div class="sec">
        <div class="t"><span class="px">05</span><span data-t="secSave"></span></div>
        <div class="seg" id="fmts"><button data-v="you" data-t="fmtYou"></button><button data-v="png" data-t="fmtPng"></button></div>
        <div class="row"><button class="m-only" id="bSaveFull" data-t="bSaveFull" disabled></button><button id="bSaveDiff" disabled></button></div>
        <div class="warn" id="bigWarn" data-t="bigWarn" hidden></div>
      </div>
      <div class="hr"></div>
      <div class="info" id="stat"></div>
      <div class="info" id="hover"></div>
      <div class="msg" id="msg"></div>
      <div class="sm" data-t="foot"></div>
      <div class="foot"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v4.5a2 2 0 0 1-2 2H7l-3 2.5v-2.5h0.5a2 2 0 0 1-2-2z"></path></svg><span>Discord · dhsmf</span></div>
    </div>
    </div>
  </div>`;
  document.documentElement.appendChild(host);
  const $ = (id) => root.getElementById(id);

  // 패널 끌기·접기
  (() => {
    let drag = null;
    $("hd").addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      const r = host.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      $("hd").setPointerCapture(e.pointerId);
    });
    $("hd").addEventListener("pointermove", (e) => {
      if (!drag) return;
      host.style.left = Math.max(0, e.clientX - drag.dx) + "px";
      host.style.top = Math.max(0, e.clientY - drag.dy) + "px";
      host.style.right = "auto";
    });
    $("hd").addEventListener("pointerup", () => (drag = null));
    $("min").addEventListener("click", () => {
      $("p").classList.toggle("min");
      $("min").textContent = $("p").classList.contains("min") ? "+" : "–";
    });
  })();

  let msgTimer = 0;
  function msg(t, warn) {
    const m = $("msg");
    m.textContent = t;
    m.className = "msg" + (warn ? " warn" : "");
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => (m.textContent = ""), 7000);
  }

  /* ---------- 지도 위 레이어 ---------- */
  // 표시층은 지도(deck.gl 층)보다 위, 사이트 화면 요소(팔레트 창, Place 막대, 버튼)보다 아래에 둔다.
  // 사이트의 지도 층(#deckgl-wrapper)과 화면 요소들은 같은 부모 아래 형제이고, 화면 요소들은 지도 층보다 뒤에 있다.
  // 그래서 우리 층을 지도 층 바로 뒤에 z-index 0으로 끼워 넣으면 그 사이에 놓인다.
  // 그 자리를 못 찾으면 예전처럼 문서 맨 위(990)에 붙인다.
  const layer = document.createElement("div");
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:990;overflow:hidden;";
  function mountLayer() {
    const wrap = document.getElementById("deckgl-wrapper");
    const parent = wrap && wrap.parentElement;
    if (parent) {
      if (layer.parentElement !== parent || layer.previousElementSibling !== wrap) wrap.after(layer);
      layer.style.zIndex = "0";
    } else if (!layer.isConnected) {
      document.documentElement.appendChild(layer);
      layer.style.zIndex = "990";
    }
  }
  const overlay = document.createElement("canvas");
  overlay.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;image-rendering:pixelated;display:none;";
  const capture = document.createElement("div");
  capture.style.cssText = "position:absolute;inset:0;display:none;cursor:crosshair;pointer-events:auto;";
  const selBox = document.createElement("div");
  selBox.style.cssText = "position:absolute;border:1px dashed #ff3bff;background:rgba(255,59,255,.08);pointer-events:none;display:none;";
  capture.appendChild(selBox);
  // 고른 구역 테두리와 네 꼭짓점 손잡이
  const frame = document.createElement("div");
  frame.style.cssText = "position:absolute;pointer-events:none;outline:1px dashed rgba(255,0,255,.85);display:none;";
  const handles = ["nw", "ne", "sw", "se"].map((k) => {
    const h = document.createElement("div");
    h.dataset.k = k;
    h.style.cssText = "position:absolute;width:12px;height:12px;margin:-6px 0 0 -6px;background:#ff3bff;border:2px solid #fff;border-radius:2px;pointer-events:auto;display:none;box-shadow:0 0 0 1px rgba(0,0,0,.5);cursor:" + (k === "nw" || k === "se" ? "nwse-resize" : "nesw-resize") + ";";
    return h;
  });
  let resizing = null; // {k,x0,y0,x1,y1}

  // 사이트는 서버에 다시 연결할 때 등 지도를 새로 만들기도 한다. 옛 지도에 붙어 있으면 표시가 지도를 따라 움직이지 않으므로,
  // 1.5초마다 지금 지도를 다시 찾아 바뀌었으면 새 지도로 옮겨 붙는다.
  const MAP_EVENTS = ["move", "render", "resize"];
  const rawMap = (m) => (m && typeof m.getMap === "function" ? m.getMap() || m : m);
  function bindMap(m) {
    if (map) { try { MAP_EVENTS.forEach((ev) => map.off(ev, place)); } catch (e) {} }
    map = rawMap(m);
    MAP_EVENTS.forEach((ev) => map.on(ev, place));
    place();
  }
  function checkMap() {
    const m = findMap();
    if (m && rawMap(m) !== map) bindMap(m);
  }
  function attachToMap(m) {
    layer.append(overlay, frame, capture, ...handles);
    mountLayer();
    bindMap(m);
    // 사이트가 화면을 다시 그리며 우리 층을 떼어 내거나 순서가 바뀌면 다시 끼운다. 지도가 바뀌었는지도 함께 본다
    setInterval(() => { mountLayer(); checkMap(); }, 1500);
    window.addEventListener("resize", place);
    // 지도 위 마우스 위치 (사이트 층이 이벤트를 먼저 받으므로 문서 전체에서 듣는다)
    window.addEventListener("pointermove", (e) => {
      if (st.mode !== "idle" || !map) return;
      const r = map.getContainer().getBoundingClientRect();
      if (e.clientX < r.left || e.clientY < r.top || e.clientX > r.right || e.clientY > r.bottom) return;
      const p = screenToPx(e.clientX, e.clientY);
      hoverPx(Math.floor(p.x), Math.floor(p.y));
    }, { passive: true });
  }

  function toScreen(x, y) {
    const p = map.project(pxToLngLat(x, y));
    const r = map.getContainer().getBoundingClientRect();
    return { x: r.left + p.x, y: r.top + p.y };
  }
  function place() {
    if (!map || !region) {
      overlay.style.display = frame.style.display = "none";
      handles.forEach((h) => (h.style.display = "none"));
      return;
    }
    const b = resizing || { x0: region.x0, y0: region.y0, x1: region.x0 + region.w, y1: region.y0 + region.h };
    const a = toScreen(b.x0, b.y0), c = toScreen(b.x1, b.y1);
    frame.style.display = "block";
    frame.style.left = a.x + "px"; frame.style.top = a.y + "px";
    frame.style.width = (c.x - a.x) + "px"; frame.style.height = (c.y - a.y) + "px";
    const showHandles = st.mode === "idle" && st.src === "manual";
    handles.forEach((h) => {
      const k = h.dataset.k;
      h.style.display = showHandles ? "block" : "none";
      h.style.left = (k[1] === "w" ? a.x : c.x) + "px";
      h.style.top = (k[0] === "n" ? a.y : c.y) + "px";
    });
    if (st.view === "off" || resizing) { overlay.style.display = "none"; return; }
    const o = toScreen(region.x0, region.y0), e = toScreen(region.x0 + region.w, region.y0 + region.h);
    overlay.style.display = "block";
    overlay.style.left = o.x + "px"; overlay.style.top = o.y + "px";
    overlay.style.width = (e.x - o.x) + "px"; overlay.style.height = (e.y - o.y) + "px";
  }
  handles.forEach((h) => {
    h.addEventListener("pointerdown", (e) => {
      if (!region || !map) return;
      e.preventDefault(); e.stopPropagation();
      h.setPointerCapture(e.pointerId);
      resizing = { k: h.dataset.k, x0: region.x0, y0: region.y0, x1: region.x0 + region.w, y1: region.y0 + region.h };
      place();
    });
    h.addEventListener("pointermove", (e) => {
      if (!resizing) return;
      const p = screenToPx(e.clientX, e.clientY), k = resizing.k;
      const gx = Math.round(p.x), gy = Math.round(p.y);
      if (k[1] === "w") resizing.x0 = Math.min(gx, resizing.x1 - 2); else resizing.x1 = Math.max(gx, resizing.x0 + 2);
      if (k[0] === "n") resizing.y0 = Math.min(gy, resizing.y1 - 2); else resizing.y1 = Math.max(gy, resizing.y0 + 2);
      const w = resizing.x1 - resizing.x0, hh = resizing.y1 - resizing.y0;
      $("regInfo").textContent = t("size", { w, h: hh }) + (w > MAX_SIDE || hh > MAX_SIDE ? t("resizeBig", { max: MAX_SIDE }) : t("resizeOk"));
      place();
    });
    const end = () => {
      if (!resizing) return;
      const b = resizing; resizing = null;
      const w = b.x1 - b.x0, hh = b.y1 - b.y0;
      if (w > MAX_SIDE || hh > MAX_SIDE) {
        msg(t("tooBig", { w, h: hh, max: MAX_SIDE }), true);
        showManualInfo();
        place(); return;
      }
      if (b.x0 === region.x0 && b.y0 === region.y0 && w === region.w && hh === region.h) { place(); return; }
      loadRegion(b.x0, b.y0, w, hh, false);
    };
    h.addEventListener("pointerup", end);
    h.addEventListener("pointercancel", end);
  });

  function screenToPx(clientX, clientY) {
    const r = map.getContainer().getBoundingClientRect();
    const ll = map.unproject([clientX - r.left, clientY - r.top]);
    return lngLatToPx(ll.lng, ll.lat);
  }

  /* ---------- 모드 ---------- */
  function setMode(m) {
    st.mode = st.mode === m ? "idle" : m;
    capture.style.display = st.mode === "idle" ? "none" : "block";
    $("bSelect").classList.toggle("on", st.mode === "select");
    $("bPick").classList.toggle("on", st.mode === "pick");
    $("bAdd").classList.toggle("on", st.mode === "add");
    $("bRemove").classList.toggle("on", st.mode === "remove");
    selBox.style.display = "none";
    place();
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && st.mode !== "idle") setMode(st.mode); });

  /* ---------- 켜고 끄기 ----------
     툴바 아이콘 클릭 → bg.js → bridge.js → 이 문서에 "regionary:toggle" 이벤트.
     숨겨도 구역·선 색·붓 자국은 그대로 두고 화면에서만 감춘다. 닫은 상태는 다음 접속에도 기억. */
  const HIDE_KEY = "regionary-hidden";
  function setHidden(h) {
    if (h && st.mode !== "idle") setMode(st.mode);
    host.style.display = h ? "none" : "";
    layer.style.display = h ? "none" : "";
    try { localStorage.setItem(HIDE_KEY, h ? "1" : "0"); } catch (e) {}
  }
  $("close").addEventListener("click", () => setHidden(true));
  document.addEventListener("regionary:toggle", () => setHidden(host.style.display !== "none"));
  try { if (localStorage.getItem(HIDE_KEY) === "1") setHidden(true); } catch (e) {}

  let down = null;
  capture.addEventListener("pointerdown", (e) => {
    e.preventDefault(); e.stopPropagation();
    capture.setPointerCapture(e.pointerId);
    const r = capture.getBoundingClientRect();
    down = { x: e.clientX, y: e.clientY, rx: e.clientX - r.left, ry: e.clientY - r.top };
    if (st.mode === "pick") pickAt(e.clientX, e.clientY);
    if (st.mode === "add" || st.mode === "remove") brushAt(e.clientX, e.clientY);
  });
  capture.addEventListener("pointermove", (e) => {
    if (map) {
      const p = screenToPx(e.clientX, e.clientY);
      hoverPx(Math.floor(p.x), Math.floor(p.y));
    }
    if (!down) return;
    if (st.mode === "select") {
      const r = capture.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      selBox.style.display = "block";
      selBox.style.left = Math.min(x, down.rx) + "px";
      selBox.style.top = Math.min(y, down.ry) + "px";
      selBox.style.width = Math.abs(x - down.rx) + "px";
      selBox.style.height = Math.abs(y - down.ry) + "px";
    } else if (st.mode === "add" || st.mode === "remove") {
      brushAt(e.clientX, e.clientY);
    }
  });
  capture.addEventListener("pointerup", (e) => {
    if (!down) return;
    const d = down; down = null;
    if (st.mode === "select") {
      selBox.style.display = "none";
      const a = screenToPx(d.x, d.y), b = screenToPx(e.clientX, e.clientY);
      const x0 = Math.floor(Math.min(a.x, b.x)), y0 = Math.floor(Math.min(a.y, b.y));
      const x1 = Math.ceil(Math.max(a.x, b.x)), y1 = Math.ceil(Math.max(a.y, b.y));
      const w = x1 - x0, h = y1 - y0;
      if (w < 2 || h < 2) { msg(t("tooSmall"), true); return; }
      if (w > MAX_SIDE || h > MAX_SIDE) { msg(t("tooBig", { w, h, max: MAX_SIDE }), true); return; }
      setMode("select");
      loadRegion(x0, y0, w, h, true);
    } else if (st.mode === "add" || st.mode === "remove") {
      scheduleRestore();
    }
  });

  /* ---------- 타일 받기 ----------
     받은 타일은 30초 동안 다시 쓴다. 구역 크기를 조절하거나 다른 곳을 골라도 겹치는 타일은 새로 받지 않는다.
     '다시 불러오기'는 언제나 새로 받는다. 빈 타일(404)도 기억해 둔다. */
  const tileCache = new Map(); // "x,y" → { t, bmp(없으면 null) }
  function pruneTiles() {
    const now = Date.now();
    for (const [k, c] of tileCache) if (now - c.t >= TILE_TTL) { if (c.bmp && c.bmp.close) c.bmp.close(); tileCache.delete(k); }
  }
  async function getTile(tx, ty, force) {
    const key = tx + "," + ty, c = tileCache.get(key);
    if (!force && c && Date.now() - c.t < TILE_TTL) return c.bmp;
    const r = await fetch(tileUrl(tx, ty), { cache: "no-store" });
    let bmp = null;
    if (r.status !== 404) {
      if (!r.ok) throw new Error("tile " + tx + "," + ty + " HTTP " + r.status);
      bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: "none" });
    }
    const old = tileCache.get(key);
    tileCache.set(key, { t: Date.now(), bmp });
    if (old && old.bmp && old.bmp !== bmp && old.bmp.close) setTimeout(() => old.bmp.close(), 0);
    return bmp;
  }
  // 구역의 지금 캔버스를 RGBA로. 실패하면 오류를 던진다
  async function fetchArea(x0, y0, w, h, force) {
    pruneTiles();
    const tx0 = Math.floor(x0 / TILE), ty0 = Math.floor(y0 / TILE);
    const tx1 = Math.floor((x0 + w - 1) / TILE), ty1 = Math.floor((y0 + h - 1) / TILE);
    const cv = new OffscreenCanvas(w, h);
    const cx = cv.getContext("2d", { willReadFrequently: true });
    const jobs = [];
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      jobs.push(getTile(tx, ty, force).then((bmp) => { if (bmp) cx.drawImage(bmp, tx * TILE - x0, ty * TILE - y0); }));
    }
    await Promise.all(jobs);
    return cx.getImageData(0, 0, w, h).data;
  }
  let loadSeq = 0; // 늦게 끝난 옛 불러오기가 새 결과를 덮지 않게

  /* ---------- 구역 불러오기 (직접 고르기) ---------- */
  async function loadRegion(x0, y0, w, h, fresh, force) {
    msg(t("loading"));
    const seq = ++loadSeq;
    let orig;
    try { orig = await fetchArea(x0, y0, w, h, force); }
    catch (err) {
      if (seq === loadSeq) msg(t("loadFail", { e: err.message }), true);
      return;
    }
    if (seq !== loadSeq || st.src !== "manual") return;
    // 붓 자국은 전체 좌표로 저장하므로, 크기만 바꾸거나 다시 불러올 때는 그대로 남는다
    if (fresh) { addSet.clear(); removeSet.clear(); }
    region = { x0, y0, w, h, orig, mask: new Uint8Array(w * h), restored: null, changed: 0 };
    overlay.width = w; overlay.height = h;
    showManualInfo();
    recompute();
    msg(t(lineColors.length ? "loaded" : "loadedPick"));
  }
  function showManualInfo() {
    ["bReload", "bPick", "bAdd", "bRemove", "bClearEdits", "bSaveFull", "bSaveDiff"].forEach((id) => ($(id).disabled = false));
    $("bigWarn").hidden = !(region.w >= 1000 || region.h >= 1000);
    $("regInfo").textContent = `${t("size", { w: region.w, h: region.h })}\n${originText()}`;
  }
  function originText() {
    const r = region;
    return t("origin", { tx: Math.floor(r.x0 / TILE), ty: Math.floor(r.y0 / TILE), lx: r.x0 % TILE, ly: r.y0 % TILE, x: r.x0, y: r.y0 });
  }
  $("bReload").addEventListener("click", () => region && loadRegion(region.x0, region.y0, region.w, region.h, false, true));
  $("bSelect").addEventListener("click", () => { if (!map) return msg(t("noMap"), true); setMode("select"); });

  /* ---------- 띄운 도안 읽기 ----------
     사이트가 지금 띄운 도안은 이 사이트의 IndexedDB "YouPlaceGuides" → "guides" → "activeGuide"에 있다.
     읽기만 한다. DB가 없을 때 새로 만들어 버리지 않도록, 만들기 단계가 열리면 바로 취소한다. */
  async function readActiveGuide() {
    try {
      if (indexedDB.databases) {
        const list = await indexedDB.databases();
        if (!list.some((d) => d.name === "YouPlaceGuides")) return { status: "none" };
      }
    } catch (e) {}
    const db = await new Promise((res, rej) => {
      const rq = indexedDB.open("YouPlaceGuides");
      let aborted = false;
      rq.onupgradeneeded = () => { aborted = true; try { rq.transaction.abort(); } catch (e) {} };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => (aborted ? res(null) : rej(rq.error));
    });
    if (!db) return { status: "none" };
    let rec = null;
    try {
      if (db.objectStoreNames.contains("guides")) {
        rec = await new Promise((res, rej) => {
          const q = db.transaction("guides", "readonly").objectStore("guides").get("activeGuide");
          q.onsuccess = () => res(q.result || null);
          q.onerror = () => rej(q.error);
        });
      }
    } finally { db.close(); }
    if (rec && rec.guide && !rec.pixels) rec = rec.guide;
    if (!rec || !rec.pixels || !(rec.width > 0) || !(rec.height > 0)) return { status: "none" };
    const name = String(rec.name || ""), w = rec.width | 0, h = rec.height | 0;
    const tX = +rec.originTileX || 0, tY = +rec.originTileY || 0, lX = +rec.originLocalX || 0, lY = +rec.originLocalY || 0;
    if (!tX && !tY && !lX && !lY) return { status: "nopos", name };
    if (w > GUIDE_MAX || h > GUIDE_MAX) return { status: "big", name, w, h };
    // pixels: base64 문자열(보통) 또는 바이트 배열
    let bytes, p = rec.pixels;
    if (typeof p === "string") { const b = atob(p); bytes = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) bytes[i] = b.charCodeAt(i); }
    else if (p instanceof ArrayBuffer) bytes = new Uint8Array(p);
    else if (ArrayBuffer.isView(p)) bytes = new Uint8Array(p.buffer, p.byteOffset, p.byteLength);
    else if (Array.isArray(p)) bytes = Uint8Array.from(p);
    else return { status: "bad", name };
    const n = w * h;
    if (bytes.length !== n * 3) return { status: bytes.length === n ? "old" : "bad", name };
    // RGB → RGBA. (0,0,0)은 투명, (1,1,1)은 검은색
    const gd = new Uint8ClampedArray(n * 4);
    for (let i = 0, j = 0, k = 0; i < n; i++, j += 3, k += 4) {
      const r = bytes[j], g = bytes[j + 1], b = bytes[j + 2];
      if (!r && !g && !b) continue;
      if (r === 1 && g === 1 && b === 1) { gd[k + 3] = 255; continue; }
      gd[k] = r; gd[k + 1] = g; gd[k + 2] = b; gd[k + 3] = 255;
    }
    return { status: "ok", guide: { id: String(rec.id || ""), name, w, h, x0: tX * TILE + lX, y0: tY * TILE + lY, tX, tY, lX, lY, gd } };
  }

  function showGuideCard() {
    const g = guide;
    guideNote("");
    $("gLoadRow").hidden = $("gDesc").hidden = true;
    $("gCard").hidden = false;
    $("gName").textContent = g.name || t("untitled");
    $("gInfo").textContent = t("gInfo", g);
    ["bAdd", "bRemove", "bClearEdits", "bSaveDiff"].forEach((id) => ($(id).disabled = false));
    $("bigWarn").hidden = !(g.w >= 1000 || g.h >= 1000);
  }
  // 노란 안내는 언어를 바꿔도 다시 쓸 수 있게 어떤 안내였는지 기억해 둔다
  let lastNote = null;
  function guideNote(n) { lastNote = n || null; $("gNote").textContent = n ? t("note_" + n.status, n) : ""; $("gNote").hidden = !n; }
  async function loadGuide(force) {
    if (!map) return msg(t("noMap"), true);
    const seq = ++loadSeq;
    msg(t("reading"));
    let r;
    try { r = await readActiveGuide(); }
    catch (err) { if (seq === loadSeq) msg(t("readFail", { e: (err && err.message) || err }), true); return; }
    if (seq !== loadSeq || st.src !== "guide") return;
    if (r.status !== "ok") {
      clearRegion(true);
      guideNote({ status: r.status, name: r.name, w: r.w, h: r.h, max: GUIDE_MAX });
      msg("");
      return;
    }
    const g = r.guide;
    msg(t("loading"));
    let orig;
    try { orig = await fetchArea(g.x0, g.y0, g.w, g.h, force); }
    catch (err) {
      if (seq === loadSeq) msg(t("loadFail", { e: err.message }), true);
      return;
    }
    if (seq !== loadSeq || st.src !== "guide") return;
    // 다른 도안으로 바뀌었으면 붓 자국을 지운다 (같은 도안이면 그대로)
    if (!guide || guide.id !== g.id || guide.x0 !== g.x0 || guide.y0 !== g.y0) { addSet.clear(); removeSet.clear(); }
    guide = g;
    region = { x0: g.x0, y0: g.y0, w: g.w, h: g.h, orig, gd: g.gd, mask: new Uint8Array(g.w * g.h), restored: null, changed: 0 };
    overlay.width = g.w; overlay.height = g.h;
    showGuideCard();
    guideCompute();
    msg(t("compared") + (force ? t("fresh") : ""));
  }
  $("bGuide").addEventListener("click", () => loadGuide(false));
  $("bGuideReload").addEventListener("click", () => loadGuide(true));

  /* 도안과 캔버스 비교: 도안에서 색이 있는 칸만 본다. 캔버스가 빈 칸이거나 색이 다르면 '다른 칸'.
     region.restored = 지금 캔버스 위에 도안 색을 덮은 모습 (저장·보기용). */
  function guideCompute() {
    const { w, h, orig, gd } = region, n = w * h;
    const m = new Uint8Array(n), out = new Uint8ClampedArray(orig);
    let colored = 0, diff = 0;
    for (let i = 0, k = 0; i < n; i++, k += 4) {
      if (!gd[k + 3]) continue;
      colored++;
      out[k] = gd[k]; out[k + 1] = gd[k + 1]; out[k + 2] = gd[k + 2]; out[k + 3] = 255;
      let same = orig[k + 3] === 255 && orig[k] === gd[k] && orig[k + 1] === gd[k + 1] && orig[k + 2] === gd[k + 2];
      if (!same && orig[k + 3] === 255 && !gd[k] && !gd[k + 1] && !gd[k + 2] && orig[k] <= 1 && orig[k + 1] <= 1 && orig[k + 2] <= 1) same = true; // 검은색
      if (!same) { m[i] = 1; diff++; }
    }
    const apply = (set, v) => {
      for (const key of set) {
        const c = key.indexOf(","), i = pxIndex(+key.slice(0, c), +key.slice(c + 1));
        if (i >= 0 && gd[i * 4 + 3]) m[i] = v;
      }
    };
    apply(addSet, 1);
    apply(removeSet, 0);
    let fix = 0;
    for (let i = 0, k = 0; i < n; i++, k += 4) {
      if (!m[i]) continue;
      if (orig[k] !== out[k] || orig[k + 1] !== out[k + 1] || orig[k + 2] !== out[k + 2] || orig[k + 3] !== out[k + 3]) fix++; else m[i] = 0;
    }
    region.mask = m; region.restored = out; region.changed = fix;
    region.gStat = { fix, colored, diff };
    renderGuideResult();
    $("stat").textContent = "";
    drawOverlay(false);
    refreshHover();
  }

  function renderGuideResult() {
    if (!region || !region.gStat) return;
    const { fix, colored, diff } = region.gStat;
    $("gEmpty").hidden = true; $("gRes").hidden = false;
    $("gCount").textContent = t("count", { n: fix });
    const pct = colored ? (fix / colored * 100) : 0;
    $("gSub").textContent = (fix ? t("gPct", { colored, pct: pct < 0.01 ? t("gLess") : pct.toFixed(2) + "%" }) : t("gSame")) +
      t("gTransp") + (fix !== diff ? t("gBefore", { n: diff }) : "");
  }

  /* ---------- 직접 고르기 / 띄운 도안과 비교 ---------- */
  function clearRegion(keepGuideUi) {
    loadSeq++;
    region = null;
    addSet.clear(); removeSet.clear();
    if (overlay.width) overlay.getContext("2d").clearRect(0, 0, overlay.width, overlay.height);
    ["bReload", "bPick", "bAdd", "bRemove", "bClearEdits", "bSaveFull", "bSaveDiff"].forEach((id) => ($(id).disabled = true));
    $("bigWarn").hidden = true;
    $("stat").textContent = ""; $("hover").textContent = "";
    $("regInfo").textContent = t("regDefault", { max: MAX_SIDE });
    if (!keepGuideUi) guideNote("");
    guide = null;
    $("gLoadRow").hidden = $("gDesc").hidden = false;
    $("gCard").hidden = true;
    $("gEmpty").hidden = false; $("gRes").hidden = true;
    place();
  }
  // 두 방식은 따로 기억해 둔다. 바꿨다가 돌아오면 하던 구역·붓 자국이 그대로 돌아온다
  const stash = {};
  function setSrc(v) {
    if (st.mode !== "idle") setMode(st.mode);
    if (region) stash[st.src] = { region, guide, add: new Set(addSet), remove: new Set(removeSet) };
    else delete stash[st.src];
    st.src = v;
    $("p").classList.toggle("gmode", v === "guide");
    root.querySelectorAll("#srcs button").forEach((b) => b.classList.toggle("on", b.dataset.v === v));
    srcLabels();
    clearRegion(false);
    if (v === "guide" && (st.view === "restored" || st.view === "mask")) setView("changed");
    if (v === "manual" && st.view === "guide") setView("changed");
    const s0 = stash[v];
    if (s0) {
      region = s0.region; guide = s0.guide;
      s0.add.forEach((k) => addSet.add(k)); s0.remove.forEach((k) => removeSet.add(k));
      overlay.width = region.w; overlay.height = region.h;
      if (v === "guide") showGuideCard(); else showManualInfo();
      recompute();
    }
  }
  function srcLabels() {
    $("vChanged").textContent = t(st.src === "guide" ? "vDiff" : "vFix");
    $("bSaveDiff").textContent = t(st.src === "guide" ? "bSaveDiff" : "bSaveFix");
  }
  root.querySelectorAll("#srcs button").forEach((b) => b.addEventListener("click", () => { if (b.dataset.v !== st.src) setSrc(b.dataset.v); }));

  /* ---------- 선 색 ---------- */
  function pxIndex(gx, gy) {
    if (!region) return -1;
    const x = gx - region.x0, y = gy - region.y0;
    if (x < 0 || y < 0 || x >= region.w || y >= region.h) return -1;
    return y * region.w + x;
  }
  function pickAt(cxp, cyp) {
    const p = screenToPx(cxp, cyp), i = pxIndex(Math.floor(p.x), Math.floor(p.y));
    if (i < 0) return msg(t("clickInside"), true);
    const o = region.orig, k = i * 4;
    if (o[k + 3] === 0) return msg(t("clickEmpty"), true);
    const c = [o[k], o[k + 1], o[k + 2]];
    if (!lineColors.some((q) => q[0] === c[0] && q[1] === c[1] && q[2] === c[2])) lineColors.push(c);
    renderChips(); recompute();
  }
  function renderChips() {
    const box = $("chips"); box.textContent = "";
    lineColors.forEach((c, idx) => {
      const s = document.createElement("span"); s.className = "chip";
      const i = document.createElement("i"); i.style.background = hex(...c);
      const hx = document.createElement("span"); hx.textContent = hex(...c);
      const b = document.createElement("button"); b.textContent = "×"; b.title = t("chipRemove");
      b.addEventListener("click", () => { lineColors.splice(idx, 1); renderChips(); recompute(); });
      s.append(i, hx, b); box.appendChild(s);
    });
    if (!lineColors.length) { const n = document.createElement("span"); n.className = "sm"; n.textContent = t("noColors"); box.appendChild(n); }
  }
  $("bPick").addEventListener("click", () => setMode("pick"));

  /* ---------- 붓 ---------- */
  function brushAt(cxp, cyp) {
    const p = screenToPx(cxp, cyp), gx = Math.floor(p.x), gy = Math.floor(p.y);
    const r = Math.floor((st.brush - 1) / 2);
    for (let dy = -r; dy <= st.brush - 1 - r; dy++) for (let dx = -r; dx <= st.brush - 1 - r; dx++) {
      const x = gx + dx, y = gy + dy, i = pxIndex(x, y);
      if (i < 0) continue;
      const key = x + "," + y;
      if (st.mode === "add") { addSet.add(key); removeSet.delete(key); region.mask[i] = 1; }
      else { removeSet.add(key); addSet.delete(key); region.mask[i] = 0; }
    }
    drawOverlay(true);
    refreshHover();
  }
  $("bAdd").addEventListener("click", () => setMode("add"));
  $("bRemove").addEventListener("click", () => setMode("remove"));
  $("bClearEdits").addEventListener("click", () => { addSet.clear(); removeSet.clear(); recompute(); });

  /* ---------- 마스크 계산 ---------- */
  function computeMask() {
    const { w, h, orig } = region, n = w * h;
    const m = new Uint8Array(n);
    const tol2 = st.tol * st.tol;
    if (lineColors.length) {
      for (let i = 0; i < n; i++) {
        const k = i * 4;
        if (orig[k + 3] === 0) continue;
        for (const c of lineColors) {
          const dr = orig[k] - c[0], dg = orig[k + 1] - c[1], db = orig[k + 2] - c[2];
          if (dr * dr + dg * dg + db * db <= tol2) { m[i] = 1; break; }
        }
      }
      if (st.thin) {
        // 3×3이 꽉 찬 덩어리(그리고 그 둘레 한 칸)는 원래 그림의 일부로 보고 뺀다
        const core = new Uint8Array(n);
        for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
          let full = 1;
          for (let dy = -1; dy <= 1 && full; dy++) for (let dx = -1; dx <= 1; dx++) if (!m[(y + dy) * w + x + dx]) { full = 0; break; }
          if (full) core[y * w + x] = 1;
        }
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (!m[i]) continue;
          let near = 0;
          for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < w && yy < h && core[yy * w + xx]) { near = 1; break; }
          }
          if (near) m[i] = 0;
        }
      }
    }
    const apply = (set, v) => {
      for (const key of set) {
        const c = key.indexOf(","), i = pxIndex(+key.slice(0, c), +key.slice(c + 1));
        if (i >= 0) m[i] = v;
      }
    };
    apply(addSet, 1);
    apply(removeSet, 0);
    return m;
  }

  /* ---------- 주변 픽셀로 메우기 ---------- */
  function inpaint(orig, mask, w, h) {
    const n = w * h;
    const col = new Uint32Array(n);
    for (let i = 0; i < n; i++) { const k = i * 4; col[i] = ((orig[k] << 24) | (orig[k + 1] << 16) | (orig[k + 2] << 8) | orig[k + 3]) >>> 0; }
    const known = new Uint8Array(n);
    let left = 0;
    for (let i = 0; i < n; i++) { if (mask[i]) left++; else known[i] = 1; }
    const NB = [[-1, 0, 2], [1, 0, 2], [0, -1, 2], [0, 1, 2], [-1, -1, 1], [1, -1, 1], [-1, 1, 1], [1, 1, 1]];
    let todo = [];
    for (let i = 0; i < n; i++) if (mask[i]) todo.push(i);
    const votes = new Map();
    while (left > 0 && todo.length) {
      // 이번 단계에서 둘레에 아는 칸이 가장 많은 칸부터 채운다
      let best = 0;
      const cnt = new Uint8Array(todo.length);
      for (let t = 0; t < todo.length; t++) {
        const i = todo[t], x = i % w, y = (i / w) | 0;
        let c = 0;
        for (const [dx, dy, wt] of NB) {
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h && known[yy * w + xx]) c += wt;
        }
        cnt[t] = c; if (c > best) best = c;
      }
      if (best === 0) break;
      const thr = best >= 4 ? Math.min(best, 4) : best;
      const fill = [], rest = [];
      for (let t = 0; t < todo.length; t++) (cnt[t] >= thr ? fill : rest).push(todo[t]);
      const newCol = new Uint32Array(fill.length);
      for (let f = 0; f < fill.length; f++) {
        const i = fill[f], x = i % w, y = (i / w) | 0;
        votes.clear();
        for (const [dx, dy, wt] of NB) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const j = yy * w + xx;
          if (!known[j]) continue;
          votes.set(col[j], (votes.get(col[j]) || 0) + wt);
        }
        let bc = 0, bv = -1;
        for (const [c, v] of votes) if (v > bv) { bv = v; bc = c; }
        newCol[f] = bc;
      }
      for (let f = 0; f < fill.length; f++) { col[fill[f]] = newCol[f]; known[fill[f]] = 1; left--; }
      todo = rest;
    }
    const out = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
      const c = col[i], k = i * 4;
      out[k] = c >>> 24; out[k + 1] = (c >>> 16) & 255; out[k + 2] = (c >>> 8) & 255; out[k + 3] = c & 255;
    }
    return { out, unfilled: left };
  }


  /* ---------- 베끼기: 둘레 무늬가 가장 비슷한 근처 칸을 찾아 그 색을 가져온다 ----------
     선 칸마다 둘레 5×5에서 멀쩡한 칸들의 배치를 본보기로 삼고, 근처의 원래 멀쩡한 칸 중
     둘레가 가장 비슷한 곳의 색을 옮겨 온다. 디더링이든 단색이든 주변과 같은 결이 나온다.
     굵은 선은 바깥 줄부터 채우고, 채운 칸은 다음 차례의 본보기에만 쓴다(베껴 올 원본으로는 안 씀). */
  function inpaintPatch(orig, mask, w, h) {
    const n = w * h, T = 2;
    let maskCount = 0; for (let i = 0; i < n; i++) maskCount += mask[i];
    // 선이 많으면 찾는 범위를 성기게 해서 시간을 줄인다
    const R = maskCount > 150000 ? 8 : 10, STEP = maskCount > 150000 ? 3 : maskCount > 25000 ? 2 : 1;
    const r = new Int16Array(n), g = new Int16Array(n), b = new Int16Array(n), a = new Int16Array(n);
    for (let i = 0, k = 0; i < n; i++, k += 4) { r[i] = orig[k]; g[i] = orig[k + 1]; b[i] = orig[k + 2]; a[i] = orig[k + 3]; }
    const known = new Uint8Array(n), src = new Uint8Array(n);
    let todo = [];
    for (let i = 0; i < n; i++) { if (mask[i]) todo.push(i); else { known[i] = 1; src[i] = 1; } }
    const OX = [], OY = [], OW = [];
    for (let dy = -T; dy <= T; dy++) for (let dx = -T; dx <= T; dx++) { if (!dx && !dy) continue; OX.push(dx); OY.push(dy); OW.push(1 / (dx * dx + dy * dy)); }
    const NO = OX.length;
    let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const out = new Uint8ClampedArray(orig);
    const tj = new Int32Array(NO), tdx = new Int32Array(NO), tdy = new Int32Array(NO), tw = new Float32Array(NO);
    const okList = new Int32Array((2 * R + 1) * (2 * R + 1));
    while (todo.length) {
      const score = new Float32Array(todo.length); let best = 0;
      for (let t = 0; t < todo.length; t++) {
        const i = todo[t], x = i % w, y = (i / w) | 0; let s = 0;
        for (let o = 0; o < NO; o++) { const xx = x + OX[o], yy = y + OY[o]; if (xx >= 0 && yy >= 0 && xx < w && yy < h && known[yy * w + xx]) s += OW[o]; }
        score[t] = s; if (s > best) best = s;
      }
      if (best <= 0) break;
      const thr = best * 0.6, fill = [], rest = [];
      for (let t = 0; t < todo.length; t++) (score[t] >= thr ? fill : rest).push(todo[t]);
      const pick = new Int32Array(fill.length);
      for (let f = 0; f < fill.length; f++) {
        const p = fill[f], px = p % w, py = (p / w) | 0;
        let nt = 0, twSum = 0;
        for (let o = 0; o < NO; o++) {
          const xx = px + OX[o], yy = py + OY[o];
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const j = yy * w + xx; if (!known[j]) continue;
          tj[nt] = j; tdx[nt] = OX[o]; tdy[nt] = OY[o]; tw[nt] = OW[o]; twSum += OW[o]; nt++;
        }
        let bc = Infinity, nOk = 0;
        const costs = [];
        const y0 = Math.max(T, py - R), y1 = Math.min(h - 1 - T, py + R), x0 = Math.max(T, px - R), x1 = Math.min(w - 1 - T, px + R);
        // 성기게 볼 때는 칸마다 시작점을 조금씩 어긋나게 해서 같은 자리만 보지 않게 한다
        const off = STEP > 1 ? (p % STEP) : 0;
        for (let qy = y0 + off % STEP; qy <= y1; qy += STEP) for (let qx = x0 + ((qy + off) % STEP); qx <= x1; qx += STEP) {
          const q = qy * w + qx; if (!src[q]) continue;
          let c = 0, miss = 0; const lim = bc * 1.15 + 1;
          for (let k = 0; k < nt; k++) {
            const j = (qy + tdy[k]) * w + qx + tdx[k], wt = tw[k], s0 = tj[k];
            if (!known[j]) { miss += wt; c += wt * 1020; if (miss > twSum * 0.4) { c = Infinity; break; } continue; }
            c += wt * (Math.abs(r[s0] - r[j]) + Math.abs(g[s0] - g[j]) + Math.abs(b[s0] - b[j]) + Math.abs(a[s0] - a[j]));
            if (c > lim) { c = Infinity; break; }
          }
          if (c === Infinity) continue;
          costs.push(q, c); if (c < bc) bc = c;
        }
        // 가장 비슷한 몇 곳 중 하나를 골라 같은 조각이 되풀이되지 않게 한다
        const cut = bc * 1.1 + 1;
        for (let k = 0; k < costs.length; k += 2) if (costs[k + 1] <= cut) okList[nOk++] = costs[k];
        pick[f] = nOk ? okList[(rnd() * nOk) | 0] : -1;
      }
      let filled = 0;
      for (let f = 0; f < fill.length; f++) {
        const p = fill[f], q = pick[f];
        if (q < 0) { rest.push(p); continue; }
        r[p] = r[q]; g[p] = g[q]; b[p] = b[q]; a[p] = a[q]; known[p] = 1; filled++;
        const k = p * 4; out[k] = r[p]; out[k + 1] = g[p]; out[k + 2] = b[p]; out[k + 3] = a[p];
      }
      if (!filled) break;
      todo = rest;
    }
    // 본보기를 못 찾은 칸(둘레가 거의 다 선)은 다수결로 마무리
    if (todo.length) {
      const m2 = new Uint8Array(n); for (const i of todo) m2[i] = 1;
      const fb = inpaint(out, m2, w, h); for (const i of todo) out.set(fb.out.subarray(i * 4, i * 4 + 4), i * 4);
      return { out, unfilled: fb.unfilled };
    }
    return { out, unfilled: 0 };
  }

  /* ---------- 섞기: 둘레 색의 평균으로 바깥부터 채운 뒤, 이웃 평균을 되풀이해 매끈하게 ---------- */
  function inpaintBlend(orig, mask, w, h) {
    const n = w * h, c = new Float32Array(n * 3), al = new Uint8Array(n), known = new Uint8Array(n);
    for (let i = 0; i < n; i++) { c[i * 3] = orig[i * 4]; c[i * 3 + 1] = orig[i * 4 + 1]; c[i * 3 + 2] = orig[i * 4 + 2]; al[i] = orig[i * 4 + 3]; known[i] = mask[i] ? 0 : 1; }
    const NB = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
    let todo = []; for (let i = 0; i < n; i++) if (mask[i]) todo.push(i);
    const idx = todo.slice();
    while (todo.length) {
      const fill = [], rest = [];
      for (const i of todo) {
        const x = i % w, y = (i / w) | 0; let s0 = 0, s1 = 0, s2 = 0, k = 0, op = 0, tr = 0;
        for (const [dx, dy] of NB) {
          const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const j = yy * w + xx; if (!known[j]) continue;
          if (al[j]) { s0 += c[j * 3]; s1 += c[j * 3 + 1]; s2 += c[j * 3 + 2]; k++; op++; } else tr++;
        }
        if (op + tr) fill.push([i, k ? s0 / k : 0, k ? s1 / k : 0, k ? s2 / k : 0, op >= tr ? 255 : 0]); else rest.push(i);
      }
      if (!fill.length) break;
      for (const [i, x0, x1, x2, aa] of fill) { c[i * 3] = x0; c[i * 3 + 1] = x1; c[i * 3 + 2] = x2; al[i] = aa; known[i] = 1; }
      todo = rest;
    }
    for (let it = 0; it < 80; it++) for (const i of idx) {
      if (!al[i]) continue;
      const x = i % w, y = (i / w) | 0; let s0 = 0, s1 = 0, s2 = 0, k = 0;
      for (const [dx, dy] of NB.slice(0, 4)) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx; if (!al[j]) continue; s0 += c[j * 3]; s1 += c[j * 3 + 1]; s2 += c[j * 3 + 2]; k++;
      }
      if (k) { c[i * 3] = s0 / k; c[i * 3 + 1] = s1 / k; c[i * 3 + 2] = s2 / k; }
    }
    const out = new Uint8ClampedArray(orig);
    for (const i of idx) { const k = i * 4; out[k] = Math.round(c[i * 3]); out[k + 1] = Math.round(c[i * 3 + 1]); out[k + 2] = Math.round(c[i * 3 + 2]); out[k + 3] = al[i]; }
    return { out, unfilled: todo.length };
  }

  const FILL = {
    patch: { fn: inpaintPatch },
    blend: { fn: inpaintBlend },
    majority: { fn: inpaint },
  };

  let restoreTimer = 0;
  function scheduleRestore() { clearTimeout(restoreTimer); restoreTimer = setTimeout(restore, 60); }
  function recompute() {
    if (!region) return;
    if (st.src === "guide") return guideCompute();
    region.mask = computeMask();
    restore();
  }
  function restore() {
    if (!region) return;
    if (st.src === "guide") return guideCompute();
    const res = (FILL[st.fill] || FILL.patch).fn(region.orig, region.mask, region.w, region.h);
    const { out, unfilled } = res;
    region.restored = out;
    let changed = 0;
    for (let i = 0, n = region.w * region.h; i < n; i++) {
      if (!region.mask[i]) continue;
      const k = i * 4, o = region.orig;
      if (o[k] !== out[k] || o[k + 1] !== out[k + 1] || o[k + 2] !== out[k + 2] || o[k + 3] !== out[k + 3]) changed++;
    }
    region.changed = changed;
    let lines = 0; for (let i = 0; i < region.mask.length; i++) lines += region.mask[i];
    region.mStat = { lines, changed, unfilled };
    renderManualStat();
    drawOverlay(false);
    refreshHover();
  }

  function renderManualStat() {
    if (!region || !region.mStat) return;
    $("stat").textContent = t("stat", { ...region.mStat, fill: t("fill_" + (FILL[st.fill] ? st.fill : "patch")) });
  }

  /* ---------- 그리기 ---------- */
  function layerImage(kind) {
    const { w, h, orig, mask, restored } = region;
    const img = new ImageData(w, h), d = img.data;
    for (let i = 0, n = w * h; i < n; i++) {
      const k = i * 4;
      if (kind === "restored") {
        d[k] = restored[k]; d[k + 1] = restored[k + 1]; d[k + 2] = restored[k + 2]; d[k + 3] = restored[k + 3];
      } else if (kind === "changed") {
        if (!mask[i]) continue;
        if (orig[k] === restored[k] && orig[k + 1] === restored[k + 1] && orig[k + 2] === restored[k + 2] && orig[k + 3] === restored[k + 3]) continue;
        d[k] = restored[k]; d[k + 1] = restored[k + 1]; d[k + 2] = restored[k + 2]; d[k + 3] = 255;
      } else if (kind === "guide") {
        if (!region.gd || !region.gd[k + 3]) continue;
        d[k] = region.gd[k]; d[k + 1] = region.gd[k + 1]; d[k + 2] = region.gd[k + 2]; d[k + 3] = 255;
      } else if (kind === "mask") {
        if (!mask[i]) continue;
        d[k] = 255; d[k + 1] = 0; d[k + 2] = 255; d[k + 3] = 255;
      }
    }
    return img;
  }
  function drawOverlay(maskOnlyQuick) {
    if (!region) return;
    const ctx = overlay.getContext("2d");
    ctx.clearRect(0, 0, region.w, region.h);
    if (st.view !== "off" && region.restored) {
      const kind = maskOnlyQuick && st.view === "changed" ? "mask" : st.view;
      ctx.putImageData(layerImage(kind), 0, 0);
    }
    overlay.style.opacity = st.opacity;
    place();
  }

  /* ---------- 마우스 위치 정보 ---------- */
  // 마지막으로 마우스가 있던 칸. 붓질이나 다시 계산한 뒤 마우스를 안 움직여도 정보를 새로 고치려고 기억해 둔다
  let lastHover = null;
  function refreshHover() { if (lastHover) hoverPx(lastHover[0], lastHover[1]); }
  function hoverPx(gx, gy) {
    lastHover = [gx, gy];
    const base = t("hoverBase", { gx, gy, tx: Math.floor(gx / TILE), ty: Math.floor(gy / TILE), lx: ((gx % TILE) + TILE) % TILE, ly: ((gy % TILE) + TILE) % TILE });
    const i = pxIndex(gx, gy);
    if (i < 0 || !region.restored) { $("hover").textContent = base; return; }
    const k = i * 4, o = region.orig, r = region.restored;
    const oc = o[k + 3] ? hex(o[k], o[k + 1], o[k + 2]) : t("empty"), now = "\n" + t("hNow", { o: oc });
    if (st.src === "guide") {
      const g = region.gd;
      if (!g[k + 3]) { $("hover").textContent = base + now + t("hTransp"); return; }
      const gc = hex(g[k], g[k + 1], g[k + 2]);
      if (region.mask[i]) $("hover").textContent = base + now + t("hGuide", { c: gc });
      else if (removeSet.has(gx + "," + gy) && (o[k] !== g[k] || o[k + 1] !== g[k + 1] || o[k + 2] !== g[k + 2] || !o[k + 3])) $("hover").textContent = base + now + t("hRemoved", { c: gc });
      else $("hover").textContent = base + now + t("hSame");
      return;
    }
    const rc = r[k + 3] ? hex(r[k], r[k + 1], r[k + 2]) : t("empty");
    $("hover").textContent = base + now + (region.mask[i] ? t("hPaint", { c: rc }) : t("hKeep"));
  }

  /* ---------- 저장 ---------- */
  function savePng(kind, name) {
    if (!region || !region.restored) return;
    const c = document.createElement("canvas"); c.width = region.w; c.height = region.h;
    c.getContext("2d").putImageData(layerImage(kind), 0, 0);
    c.toBlob((b) => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      msg(t("saved", { name }));
    }, "image/png");
  }
  // 파일 이름: RGNY_저장한 날짜-시각(이 컴퓨터 시간)_restored|_fix.확장자
  const baseName = () => {
    const d = new Date(), p = (v) => String(v).padStart(2, "0");
    return `RGNY_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  };

  /* .you 도안 (YouPlace 도안 파일, version 2.1)
     JSON. pixels = 칸마다 R,G,B 3바이트를 왼쪽 위부터 줄 순서로 이어 base64.
     투명 칸은 (0,0,0), 진짜 검은색은 (1,1,1)로 적는다. 위치는 왼쪽 위 칸의 타일 번호와 타일 안 좌표. */
  function saveYou(kind, name, label) {
    if (!region || !region.restored) return;
    msg(t("making"));
    setTimeout(() => {
      const src = layerImage(kind).data, n = region.w * region.h;
      const rgb = new Uint8Array(n * 3);
      for (let i = 0, k = 0, j = 0; i < n; i++, k += 4, j += 3) {
        if (!src[k + 3]) continue; // 투명 → 0,0,0
        let r = src[k], g = src[k + 1], b = src[k + 2];
        if (!r && !g && !b) r = g = b = 1; // 검은색은 투명과 겹치지 않게
        rgb[j] = r; rgb[j + 1] = g; rgb[j + 2] = b;
      }
      const parts = [], CH = 3 * 0x4000; // 3의 배수로 끊어 base64를 이어 붙임
      for (let o = 0; o < rgb.length; o += CH) parts.push(btoa(String.fromCharCode.apply(null, rgb.subarray(o, o + CH))));
      const tx = Math.floor(region.x0 / TILE), ty = Math.floor(region.y0 / TILE);
      const lx = region.x0 % TILE, ly = region.y0 % TILE, now = new Date().toISOString();
      const doc = {
        version: "2.1",
        guide: {
          id: String(Date.now()),
          name: label,
          pixels: parts.join(""),
          originTileX: tx, originTileY: ty, originLocalX: lx, originLocalY: ly,
          width: region.w, height: region.h, createdAt: now
        },
        exportedAt: now
      };
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" }));
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      msg(t("saved", { name }));
    }, 30);
  }
  function save(kind) {
    const tail = kind === "restored" ? "_restored" : "_fix", base = baseName(), stamp = base.slice(5);
    if (st.fmt === "you") saveYou(kind, base + tail + ".you", "Regionary_" + stamp + tail);
    else savePng(kind, base + tail + ".png");
  }
  $("bSaveFull").addEventListener("click", () => save("restored"));
  $("bSaveDiff").addEventListener("click", () => save("changed"));
  const setFmt = (v) => { st.fmt = v; root.querySelectorAll("#fmts button").forEach((b) => b.classList.toggle("on", b.dataset.v === v)); };
  root.querySelectorAll("#fmts button").forEach((b) => b.addEventListener("click", () => setFmt(b.dataset.v)));
  setFmt(st.fmt);

  /* ---------- 설정 연결 ---------- */
  $("tol").value = st.tol; $("tolv").textContent = st.tol;
  $("tol").addEventListener("input", (e) => { st.tol = +e.target.value; $("tolv").textContent = st.tol; clearTimeout(restoreTimer); restoreTimer = setTimeout(recompute, 120); });
  $("fill").value = st.fill;
  const showFillDesc = () => { $("fillDesc").textContent = t("fillDesc_" + (FILL[st.fill] ? st.fill : "patch")); };
  showFillDesc();
  $("fill").addEventListener("change", (e) => { st.fill = e.target.value; showFillDesc(); msg(t("filling")); setTimeout(restore, 20); });
  $("thin").checked = st.thin;
  $("thin").addEventListener("change", (e) => { st.thin = e.target.checked; recompute(); });
  $("brush").value = st.brush;
  $("brush").addEventListener("input", (e) => { st.brush = +e.target.value; $("brushv").textContent = t("brushVal", { n: st.brush }); });
  $("op").value = st.opacity;
  $("op").addEventListener("input", (e) => { st.opacity = +e.target.value; overlay.style.opacity = st.opacity; });
  function setView(v) {
    st.view = v;
    root.querySelectorAll("#views button").forEach((b) => b.classList.toggle("on", b.dataset.v === v));
    drawOverlay(false);
  }
  root.querySelectorAll("#views button").forEach((b) => b.addEventListener("click", () => setView(b.dataset.v)));
  /* ---------- 언어 ---------- */
  let mapState = "mapFinding";
  function applyLang() {
    root.querySelectorAll("[data-t]").forEach((e) => { e.textContent = t(e.dataset.t); });
    root.querySelectorAll("[data-tt]").forEach((e) => { e.title = t(e.dataset.tt); });
    root.querySelectorAll("#langs button").forEach((b) => b.classList.toggle("on", b.dataset.v === lang));
    handles.forEach((h) => (h.title = t("handle")));
    $("optPatch").textContent = t("fill_patch") + t("fillDefault");
    $("mapst").textContent = t(mapState);
    $("brushv").textContent = t("brushVal", { n: st.brush });
    srcLabels(); showFillDesc(); renderChips();
    if (lastNote) guideNote(lastNote);
    if (!region) $("regInfo").textContent = t("regDefault", { max: MAX_SIDE });
    else if (st.src === "guide") { if (guide) { $("gName").textContent = guide.name || t("untitled"); $("gInfo").textContent = t("gInfo", guide); } renderGuideResult(); }
    else { $("regInfo").textContent = `${t("size", { w: region.w, h: region.h })}\n${originText()}`; renderManualStat(); }
    refreshHover();
  }
  function setLang(v) {
    lang = v;
    try { localStorage.setItem(LANG_KEY, v); } catch (e) {}
    $("msg").textContent = "";
    applyLang();
  }
  root.querySelectorAll("#langs button").forEach((b) => b.addEventListener("click", () => { if (b.dataset.v !== lang) setLang(b.dataset.v); }));
  applyLang();
  setView(st.view);
  renderChips();
  setSrc(st.src);

  /* ---------- 시작 ---------- */
  let tries = 0;
  const finder = setInterval(() => {
    tries++;
    const m = findMap();
    if (m) {
      clearInterval(finder);
      attachToMap(m);
      mapState = "mapOk"; $("mapst").textContent = t(mapState);
      $("mapst").parentElement.className = "st ok";
    } else if (tries > 120) {
      clearInterval(finder);
      mapState = "mapBad"; $("mapst").textContent = t(mapState);
      $("mapst").parentElement.className = "st bad";
      msg(t("mapBadMsg"), true);
    }
  }, 1000);
})();

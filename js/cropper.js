// 사진 자르기: 사진 위를 손가락으로 끌어 필요한 부분만 고르면 그 부분만 글자 읽기에 써요.
// cropImages(files) → 잘린(또는 그대로인) 사진 목록. 취소하면 null.

export async function cropImages(files) {
  const out = [];
  for (let k = 0; k < files.length; k++) {
    const r = await cropOne(files[k], k + 1, files.length);
    if (r === null) return null;
    out.push(r);
  }
  return out;
}

function cropOne(file, no, total) {
  return new Promise(async resolve => {
    let bm;
    try { bm = await createImageBitmap(file); } catch { resolve(file); return; }
    const ov = document.createElement('div');
    ov.className = 'icrop';
    ov.innerHTML = `<div class="icrop-top"><b>사진 ${no}${total > 1 ? ' / ' + total : ''}</b><span>필요한 부분만 손가락으로 끌어서 고르세요</span></div>
      <div class="icrop-stage"><canvas></canvas><div class="icrop-box" hidden></div></div>
      <div class="icrop-bar"><button type="button" data-c="cancel">취소</button><button type="button" data-c="reset">다시 고르기</button><button type="button" data-c="all">자르지 않고 쓰기</button><button type="button" class="pri" data-c="ok" disabled>이 부분만 쓰기</button></div>`;
    document.body.appendChild(ov);
    const cv = ov.querySelector('canvas'), box = ov.querySelector('.icrop-box'), stage = ov.querySelector('.icrop-stage'), ok = ov.querySelector('[data-c=ok]');
    const fit = () => {
      const r = stage.getBoundingClientRect(), sc = Math.min(r.width / bm.width, r.height / bm.height, 1);
      cv.width = Math.round(bm.width * sc); cv.height = Math.round(bm.height * sc);
      cv.getContext('2d').drawImage(bm, 0, 0, cv.width, cv.height);
    };
    fit();
    let sel = null, start = null;
    const pos = e => { const r = cv.getBoundingClientRect(); return { x: Math.max(0, Math.min(r.width, e.clientX - r.left)), y: Math.max(0, Math.min(r.height, e.clientY - r.top)), r }; };
    const draw = () => {
      if (!sel) { box.hidden = true; ok.disabled = true; return; }
      const r = cv.getBoundingClientRect(), s = stage.getBoundingClientRect();
      Object.assign(box.style, { left: r.left - s.left + sel.x + 'px', top: r.top - s.top + sel.y + 'px', width: sel.w + 'px', height: sel.h + 'px' });
      box.hidden = false; ok.disabled = sel.w < 12 || sel.h < 12;
    };
    cv.addEventListener('pointerdown', e => { e.preventDefault(); cv.setPointerCapture(e.pointerId); start = pos(e); sel = { x: start.x, y: start.y, w: 0, h: 0 }; draw(); });
    cv.addEventListener('pointermove', e => { if (!start) return; const p = pos(e); sel = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) }; draw(); });
    const end = () => { start = null; if (sel && (sel.w < 12 || sel.h < 12)) { sel = null; draw(); } };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    const done = v => { ov.remove(); bm.close?.(); resolve(v); };
    ov.addEventListener('click', e => {
      const c = e.target.closest('[data-c]')?.dataset.c; if (!c) return;
      if (c === 'cancel') done(null);
      else if (c === 'all') done(file);
      else if (c === 'reset') { sel = null; draw(); }
      else if (c === 'ok' && sel) {
        const r = cv.getBoundingClientRect(), k = bm.width / r.width;
        const sx = Math.round(sel.x * k), sy = Math.round(sel.y * k), sw = Math.round(sel.w * k), sh = Math.round(sel.h * k);
        const o = document.createElement('canvas'); o.width = sw; o.height = sh;
        o.getContext('2d').drawImage(bm, sx, sy, sw, sh, 0, 0, sw, sh);
        o.toBlob(b => done(b ? new File([b], 'crop.png', { type: 'image/png' }) : file), 'image/png');
      }
    });
  });
}

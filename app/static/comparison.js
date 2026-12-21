// Align observed values on a calendar axis. Never forward-fill an absent close.
const comparisons = (() => {
  const day = 86400000, week = 7 * day;
  const factors = {
    dxy: ['DXY', 'Индекс доллара', 2, 5],
    dgs2: ['US 2Y', 'Доходность США, 2 года', 2, 5],
    nfci: ['NFCI', 'Финансовые условия', 3, 10],
    gli: ['GLI', 'Ликвидность', 2, 40]
  };
  function align(daily, data, key) {
    const levels = key === 'gli'
      ? Object.fromEntries((data.gli || []).map(p => [p.date, p.gli]))
      : data.comparisons?.[key] || {};
    return daily.filter(p => p.btc > 0 && Number.isFinite(levels[p.date]))
      .map(p => ({time:Date.parse(p.date), btc:p.btc, value:levels[p.date]}));
  }

  // Last paired close per week ending Friday. A missing week breaks both adjacent returns.
  function rolling(rows, key) {
    if (key === 'gli' || rows.length < 41) return [];
    const closes = new Map();
    for (const row of rows) {
      const friday = row.time + (12 - new Date(row.time).getUTCDay()) % 7 * day;
      closes.set(friday, row);
    }
    const pairs = [], result = [];
    for (const [time, b] of closes) {
      if (time > rows.at(-1).time) break;
      const a = closes.get(time - week);
      if (a) pairs.push({time, x:Math.log(b.btc / a.btc),
        y:key === 'dxy' ? Math.log(b.value / a.value) : b.value - a.value});
      while (pairs.length && pairs[0].time <= time - 52 * week) pairs.shift();
      if (pairs.length < 40 || !a) continue;
      const meanX = pairs.reduce((s,p) => s+p.x, 0) / pairs.length;
      const meanY = pairs.reduce((s,p) => s+p.y, 0) / pairs.length;
      let xx=0, yy=0, xy=0;
      for (const p of pairs) {
        const dx = p.x-meanX, dy = p.y-meanY;
        xx += dx*dx;
        yy += dy*dy;
        xy += dx*dy;
      }
      if (xx > 0 && yy > 0) result.push({time, value:xy / Math.sqrt(xx*yy), count:pairs.length});
    }
    return result;
  }

  function surface(canvas) {
    const {width:w, height:h} = canvas.getBoundingClientRect();
    const scale = window.devicePixelRatio || 1;
    canvas.width = w * scale;
    canvas.height = h * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale,scale);
    ctx.font = '12px Manrope, Segoe UI';
    return {ctx,w,h};
  }
  function extent(rows, field) {
    const values = rows.map(r => r[field]).filter(Number.isFinite);
    const lo = Math.min(...values), hi = Math.max(...values);
    const pad = (hi-lo)*.1 || Math.abs(hi)*.02 || 1;
    return [lo-pad, hi+pad];
  }
  function path(ctx, rows, x, y, field, color, maxGap) {
    ctx.beginPath();
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2;
    let previous = null;
    for (const r of rows) {
      if (!Number.isFinite(r[field])) {previous=null; continue;}
      const px=x(r.time), py=y(r[field]);
      if (previous == null || r.time-previous > maxGap) {
        ctx.moveTo(px,py);
        ctx.fillRect(px-1,py-1,2,2);
      } else ctx.lineTo(px,py);
      previous=r.time;
    }
    ctx.stroke();
  }
  function rule(ctx, x1, y1, x2, y2, color) {
    ctx.strokeStyle=color;
    ctx.lineWidth=1;
    ctx.beginPath();
    ctx.moveTo(x1,y1);
    ctx.lineTo(x2,y2);
    ctx.stroke();
  }
  function draw({canvas, series, key, symbol, color, range, num, date, tickDate}) {
    const main = canvas.id === 'overview-chart';
    const wrap = canvas.parentElement, tip = wrap.querySelector('.tooltip');
    const strip = document.querySelector('#rolling');
    const [label, name, digits, gap] = factors[key];
    const end = series.at(-1)?.time;
    const start = range === 'all' ? series[0]?.time : end - Number(range)*day;
    const rows = series.filter(r => r.time >= start);
    const ready = rows.filter(r => Number.isFinite(r.btc) && Number.isFinite(r.value)).length >= 2;
    const corr = main && ready ? rolling(series,key).filter(r => r.time >= rows[0].time) : [];
    const output = document.querySelector('#rolling-value');
    const format = v => num(v,digits) + (key==='dgs2' && v!=null ? '%' : '');
    if (main) {
      strip.hidden = !corr.length;
      document.querySelector('#factor-label').textContent = name + ' · ' + label;
      document.querySelector('#coin-label').textContent = symbol + ', $';
      document.querySelector('#comparison-date').textContent = ready ? 'По '+date(end) : '';
      canvas.setAttribute('aria-label', name + ' слева и цена ' + symbol + ' справа');
    }
    wrap.querySelector('.chart-empty').classList.toggle('hidden',ready);
    tip.classList.add('hidden');
    canvas.onpointermove = canvas.onpointerleave = canvas.onpointerdown = null;
    const {ctx,w,h} = surface(canvas);
    if (!ready) return;
    const first = rows[0].time, span = end-first;
    const mint = '#087f78', ink = '#697185', violet = '#5861cf';
    const [lo,hi]=extent(rows,'value'), [low,high]=extent(rows,'btc');
    const left = Math.ceil(Math.max(...[lo,hi].map(v=>ctx.measureText(format(v)).width)))+10;
    const price = v => num(v,high<1 ? 5 : high<100 ? 2 : 0);
    const right = w-Math.ceil(Math.max(...[low,high].map(v=>ctx.measureText(price(v)).width)))-10;
    const width=right-left, height=h-41;
    const x=t=>left+(t-first)/span*width;
    const y=v=>14+(hi-v)/(hi-lo)*height;
    const yCoin=v=>14+(high-v)/(high-low)*height;
    const lower = corr.length ? surface(strip.querySelector('canvas')) : null;
    const yCorr = v => 8+(1-v)*(lower.h-16)/2;
    const at = time => corr.findLast(r=>r.time<=time && time-r.time<week);
    const last = at(end);
    if (lower) {
      document.querySelector('#explain-comparison').onclick = () => {
        const a=rows[0], b=rows.at(-1);
        const info=last ? `Корреляция недельных изменений за 52 недели на ${date(last.time)} равна ${num(last.value,3)} (${last.count} пар).` : '';
        const detail=`Сравни ${symbol} и ${label} за период с ${date(first)} по ${date(end)}. Цена ${symbol} от ${markets.dollars(a.btc)} до ${markets.dollars(b.btc)}, ${label} от ${format(a.value)} до ${format(b.value)}. ${info} Объясни простыми словами, что это означает и чего из этого заключить нельзя.`;
        document.dispatchEvent(new CustomEvent('explain',{detail:{question:detail,symbol}}));
      };
    }

    function paint(row) {
      ctx.clearRect(0,0,w,h);
      for (let i=0;i<5;i++) {
        const yy=14+i*height/4;
        rule(ctx,left,yy,right,yy,'#e6e9f1');
        ctx.fillStyle=mint;
        ctx.textAlign='right';
        ctx.fillText(format(hi-(hi-lo)*i/4),left-7,yy+4);
        ctx.fillStyle=color;
        ctx.textAlign='left';
        ctx.fillText(price(high-(high-low)*i/4),right+7,yy+4);
      }
      const ticks=Math.min(rows.length,Math.max(2,Math.floor(width/110)+1));
      ctx.fillStyle=ink;
      for (let i=0;i<ticks;i++) {
        const t=first+span*i/(ticks-1);
        ctx.textAlign=i===0?'left':i===ticks-1?'right':'center';
        ctx.fillText(tickDate(t,span/day),x(t),h-4);
      }
      path(ctx,rows,x,y,'value',mint,gap*day);
      path(ctx,rows,x,yCoin,'btc',color,gap*day);
      if (lower) {
        const c=lower.ctx;
        c.clearRect(0,0,w,lower.h);
        c.textAlign='right';
        c.fillStyle=ink;
        for (const v of [1,0,-1]) {
          rule(c,left,yCorr(v),right,yCorr(v),v?'#eef0f6':'#b3bace');
          c.fillText(v===1?'+1':String(v),left-7,yCorr(v)+4);
        }
        path(c,corr,x,yCorr,'value',violet,week);
        const current = row ? at(row.time) : last;
        output.textContent=current ? (current.value>0?'+':'')+num(current.value) : '—';
        output.title=current ? date(current.time)+' · '+current.count+' пар' : 'Недостаточно данных';
        if (row) rule(c,x(row.time),8,x(row.time),lower.h-8,'#9299ac');
        if (current) {
          c.beginPath();
          c.arc(x(current.time),yCorr(current.value),3,0,Math.PI*2);
          c.fill();
        }
      }
      tip.classList.toggle('hidden',!row);
      if (!row) return;
      const xx=x(row.time);
      ctx.setLineDash([3,4]);
      rule(ctx,xx,14,xx,14+height,'#9299ac');
      ctx.setLineDash([]);
      for (const [value,scale,shade] of [[row.value,y,mint],[row.btc,yCoin,color]]) {
        if (value==null) continue;
        ctx.fillStyle=shade;
        ctx.beginPath();
        ctx.arc(xx,scale(value),3.5,0,Math.PI*2);
        ctx.fill();
      }
      const source=row.source && row.source!==row.time ? ' ('+date(row.source)+')' : '';
      tip.innerHTML=`<b>${date(row.time)}</b><br>${label} · ${format(row.value)}${source}<br>${symbol} · ${markets.dollars(row.btc)}`;
      tip.style.left=Math.max(0,xx+tip.offsetWidth+12>w?xx-tip.offsetWidth-12:xx+12)+'px';
      tip.style.top='12px';
    }
    function hover(e) {
      const t=first+(e.clientX-canvas.getBoundingClientRect().left-left)/width*span;
      paint(rows.reduce((best,p)=>Math.abs(p.time-t)<Math.abs(best.time-t)?p:best));
    }
    for (const target of lower ? [canvas,strip.querySelector('canvas')] : [canvas]) {
      target.onpointermove=hover;
      target.onpointerdown=hover;
      target.onpointerleave=e=>{if (e.pointerType!=='touch') paint(null);};
    }
    paint(null);
  }
  return {align,rolling,draw};
})();

(() => {
  'use strict';
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const state = {data:null,status:null,price:null,ranges:{overview:'365',liquidity:'365'},hover:{},overviewMode:'btc',analogsMode:'score',shift:0,reports:[],lastUpdate:null,busy:false};
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const num = (v, digits=2) => v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString('ru-RU',{maximumFractionDigits:digits});
  const pct = v => v == null ? '—' : `${Number(v)>0?'+':''}${num(v)}%`;
  const money = v => v == null ? '—' : '$'+num(v,0);
  const date = v => { if (!v) return '—'; const d = new Date(v); return isNaN(d) ? esc(v) : d.toLocaleDateString('ru-RU',{day:'2-digit',month:'short',year:'numeric'}); };
  const datetime = v => {if(!v)return '—'; const d=new Date(v); return isNaN(d)?esc(v):d.toLocaleString('ru-RU',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});};
  const val = v => v == null || v === '' ? '—' : typeof v === 'number' ? num(v) : esc(v);
  const units = {dxy13:'лог-%', us2:'п.п.', baa:'п.п.', gli:'σ', cta:'баллы', nfci:'изменение индекса за 4 недели', maxvol:'σ', btc_vol:'% годовых'};
  const signalValue = x => x.value == null ? '—' : `${val(x.value)} ${units[x.id] || ''}`;
  const translate = v => ({bullish:'Позитивный',bearish:'Негативный',neutral:'Нейтральный',positive:'Позитивный',negative:'Негативный',high:'Высокий',low:'Низкий',medium:'Умеренный',risk_on:'Risk-on',risk_off:'Risk-off',unknown:'Нет данных'}[String(v||'').toLowerCase()] || val(v));
  async function api(url, opts) { const r=await fetch(url,opts); if(!r.ok){let msg='Ошибка сервера';try{const x=await r.json();msg=x.detail||x.error||msg}catch{} throw new Error(typeof msg==='string'?msg:'Ошибка сервера');} return r.json(); }
  function showPage(){let name=location.hash.slice(1)||'overview'; if(!['overview','signals','liquidity','analogs','analyst'].includes(name)) name='overview'; $$('.page').forEach(e=>e.classList.toggle('hidden',e.id!==name)); $$('#nav a').forEach(e=>e.classList.toggle('active',e.dataset.page===name)); $('#crumb').textContent=({overview:'ОБЗОР',liquidity:'ЛИКВИДНОСТЬ GLI',signals:'СИГНАЛЫ',analogs:'АНАЛОГИ',analyst:'AI-АНАЛИТИК'})[name]; requestAnimationFrame(drawCharts); }
  window.addEventListener('hashchange',showPage); showPage();
  function metric(label,value,detail){return `<div class="metric"><div class="metric-label">${label}</div><div class="metric-value">${value}</div><div class="metric-detail">${detail}</div></div>`;}
  function table(headers,rows){return `<div class="table-scroll"><table class="data-table"><thead><tr>${headers.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;}
  function render(){const d=state.data;
    if(!d)return;
    const s=d.summary||{}, signals=d.signals||[], gli=d.gli||[], latest=gli.at(-1)||{};
    $('#metrics').innerHTML=metric('Bitcoin / USD',money(s.btc),`Недельный срез · ${date(s.as_of)}`)+metric('Макрооценка',num(s.score),'Шкала от 0 до 100')+metric('Режим рынка',translate(s.regime),'На основе доступных сигналов')+metric('Риск BTC',translate(s.risk),'На основе волатильности BTC');
    $('#liquidity-metrics').innerHTML=metric('Индекс GLI',num(latest.gli),'Последнее значение')+metric('Доступность GLI',date(latest.date),'Месяц закрыт за 20 дней до этой даты')+metric('Bitcoin / USD',money(s.btc),`Недельный срез · ${date(s.as_of)}`)+metric('Фаза GLI',val(latest.phase),'Последняя доступная фаза');
    $('#pulse-list').innerHTML=signals.length?signals.slice(0,5).map(x=>`<div class="pulse-item"><div><strong>${esc(x.name)}</strong><small>${signalValue(x)} · ${date(x.as_of)}</small></div><span class="pill ${x.status === 'Риск' ? 'risk' : 'neutral'}">${translate(x.status)}</span></div>`).join(''):'<div class="empty">Сигналы пока недоступны</div>';
    const names={dg:'Компонент DG',cb:'Компонент CB',psl:'Компонент PSL',xb:'Компонент XB',spr:'Компонент SPR'};
    $('#components').innerHTML=Object.entries(names).map(([k,n])=>`<div class="component"><h3>${n} · ${k.toUpperCase()}</h3><strong>${num(latest[k])}</strong><p>Последнее доступное значение · ${date(latest.date)}</p></div>`).join('');
    $('#signals-table').innerHTML=signals.length?table(['Индикатор','Значение','Состояние','Оценка','Дата'],signals.map(x=>`<tr><td>${esc(x.name)}${x.description?`<small>${esc(x.description)}</small>`:''}</td><td>${signalValue(x)}</td><td><span class="pill ${x.status === 'Риск' ? 'risk' : 'neutral'}">${translate(x.status)}</span></td><td>${num(x.score)}</td><td>${date(x.as_of)}</td></tr>`)):'<div class="empty">Нет доступных сигналов</div>';
    $('#effectiveness').innerHTML=(d.effectiveness||[]).length?(d.effectiveness||[]).map(x=>`<div class="component"><h3>${esc(x.name)}</h3><strong>${pct(x.recent?.median_return)}</strong><p>Последние 5 лет: медианная доходность · ${num(x.recent?.count,0)} наблюдений</p><p>Доля положительных: ${x.recent?.positive_share==null?'—':num(x.recent.positive_share)+'%'}</p><p>Вся история: ${pct(x.long?.median_return)} · ${num(x.long?.count,0)} наблюдений · ${x.long?.positive_share==null?'—':num(x.long.positive_share)+'%'} положительных</p></div>`).join(''):'<div class="empty">Недостаточно данных для оценки результативности</div>';
    const a=(state.analogsMode === 'factors' ? d.factor_analogs : d.analogs)||[]; $('#analogs-table').innerHTML=a.length?table(['Горизонт','Наблюдений','Медианная доходность','Положительных','Худшая просадка','Примеры'],a.map(x=>`<tr><td>${num(x.weeks,0)} недель</td><td>${num(x.count,0)}</td><td>${pct(x.median_return)}</td><td>${x.positive_share==null?'—':num(x.positive_share)+'%'}</td><td>${pct(x.worst_drawdown)}</td><td>${(x.examples||[]).map(e=>`${date(e.date)}: ${pct(e.return)}`).join('<br>')||'—'}</td></tr>`)):'<div class="empty">Недостаточно данных для поиска аналогов</div>';
    renderCorrelation();
    drawCharts();
  }
  function drawCharts(){['overview','liquidity'].forEach(drawChart)}
  function drawChart(id){if (id === 'overview' && state.overviewMode === 'btc') return drawBtc();
    const canvas=$(`#${id}-chart`); if(!canvas||!canvas.offsetWidth)return; const d=state.data||{}, g=d.gli||[], series=d.series||[]; let rows = g.map(point => {
      const shift = id === 'liquidity' ? state.shift : 0;
      const target = Date.parse(point.date) + shift * 7 * 86400000;
      const targetDate = new Date(target).toISOString().slice(0, 10);
      const btc = priceAt(series, target);
      return {date: targetDate, sourceDate: point.date, gli: point.gli, btc};
    }); if(!rows.length)rows=series.map(x=>({date:x.date,btc:x.btc,gli:null})); const n=state.ranges[id]; if(n!=='all'&&rows.length){let end=new Date(rows.at(-1).date).getTime(), start=end-Number(n)*86400000;rows=rows.filter(x=>new Date(x.date).getTime()>=start);} rows=rows.filter(x=>x.gli!=null||x.btc!=null); const wrap=canvas.parentElement;
    wrap.querySelector('.chart-empty').classList.toggle('hidden',rows.length>1);
    const rect=canvas.getBoundingClientRect(), ratio=window.devicePixelRatio||1;
    canvas.width=rect.width*ratio;
    canvas.height=rect.height*ratio;
    const ctx=canvas.getContext('2d');
    ctx.scale(ratio,ratio);
    let w=rect.width,h=rect.height,p={l:46,r:47,t:14,b:27},cw=w-p.l-p.r,ch=h-p.t-p.b; if(rows.length<2||cw<20)return;
    const ext=k=>{const values=rows.map(x=>Number(x[k])).filter((v,i)=>rows[i][k]!=null&&Number.isFinite(v));
    if(!values.length)return [0,1];
    let lo=Math.min(...values),hi=Math.max(...values), pad=(hi-lo)*.12||Math.abs(hi)*.02||1;
    return [lo-pad,hi+pad]};
    const eg=ext('gli'),eb=ext('btc');
    const x=i=>p.l+i*cw/(rows.length-1),y=(v,e)=>p.t+(e[1]-v)*ch/(e[1]-e[0]);
    ctx.font='10px Segoe UI';
    ctx.fillStyle='#70847f';
    ctx.strokeStyle='#263536';
    ctx.lineWidth=1;for(let i=0;i<5;i++){let yy=p.t+i*ch/4;
    ctx.beginPath();
    ctx.moveTo(p.l,yy);
    ctx.lineTo(w-p.r,yy);
    ctx.stroke();
    ctx.textAlign='right';
    ctx.fillText(num(eg[1]-(eg[1]-eg[0])*i/4,1),p.l-7,yy+3);
    ctx.textAlign='left';
    ctx.fillText(num(eb[1]-(eb[1]-eb[0])*i/4,0),w-p.r+6,yy+3)}
    for(let i=0;i<4;i++){let ix=Math.round(i*(rows.length-1)/3);
    ctx.textAlign=i===0?'left':i===3?'right':'center';
    ctx.fillText(date(rows[ix].date).replace(/ г\.$/,''),x(ix),h-4)}
    function line(k,e,color){ctx.strokeStyle=color;
    ctx.lineWidth=1.8;
    ctx.beginPath();
    let started=false;rows.forEach((v,i)=>{if(v[k]==null){started=false;return}const xx=x(i),yy=y(Number(v[k]),e);
    if(!started){ctx.moveTo(xx,yy);started=true}else ctx.lineTo(xx,yy)});
    ctx.stroke()}line('gli',eg,'#a6e3cb');line('btc',eb,'#e4b46e');
    let idx=state.hover[id];
    const tip=wrap.querySelector('.tooltip');
    if(idx!=null&&rows[idx]){let row=rows[idx],xx=x(idx);
    ctx.strokeStyle='#6b8580';
    ctx.setLineDash([3,4]);
    ctx.beginPath();
    ctx.moveTo(xx,p.t);
    ctx.lineTo(xx,p.t+ch);
    ctx.stroke();
    ctx.setLineDash([]);[['gli',eg,'#a6e3cb'],['btc',eb,'#e4b46e']].forEach(([k,e,c])=>{if(row[k]!=null){ctx.fillStyle=c;
    ctx.beginPath();
    ctx.arc(xx,y(row[k],e),3,0,Math.PI*2);
    ctx.fill()}});
    tip.innerHTML=`<b>${date(row.date)}</b><br>GLI: ${num(row.gli)}${row.sourceDate && row.sourceDate !== row.date ? ` (${date(row.sourceDate)})` : ''}<br>BTC: ${money(row.btc)}`;
    tip.classList.remove('hidden');
    tip.style.left=Math.min(Math.max(0,xx+12),w-145)+'px';
    tip.style.top='12px'}else tip.classList.add('hidden');
    canvas.onmousemove=e=>{let xx=e.clientX-canvas.getBoundingClientRect().left;
    state.hover[id]=Math.max(0,Math.min(rows.length-1,Math.round((xx-p.l)/cw*(rows.length-1))));
    drawChart(id)};
    canvas.onmouseleave=()=>{state.hover[id]=null;
    drawChart(id)};
  }


  function drawBtc() {
    const canvas = $('#overview-chart');
    if (!canvas || !canvas.offsetWidth) return;
    const daily = (state.data?.daily || []).filter(p => p.btc != null && Number.isFinite(Number(p.btc)));
    let rows = daily.map(p => ({time: Date.parse(p.date), value: Number(p.btc)}))
      .filter(p => Number.isFinite(p.time)).sort ( (a, b) => a.time - b.time );
    const live = state.price || {};
    if (live.live === true && live.price != null && live.at && Number.isFinite(Date.parse(live.at))) {
      const point = {time: Date.parse(live.at), value: Number(live.price), live: true};
      if (Number.isFinite(point.value) && (!rows.length || point.time >= rows[rows.length - 1].time)) rows.push(point);
    }
    const range = state.ranges.overview;
    if (range !== 'all' && rows.length) {
      const start = rows[rows.length - 1].time - Number(range) * 86400000;
      rows = rows.filter(p => p.time >= start);
    }
    const wrap = canvas.parentElement;
    wrap.querySelector('.chart-empty').classList.toggle('hidden', rows.length > 1);
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    canvas.width = rect.width * ratio;
    canvas.height = rect.height * ratio;
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    if (rows.length < 2) { $('#btc-summary').textContent = ''; return; }
    const first = rows[0], last = rows[rows.length - 1];
    const change = first.value ? (last.value / first.value - 1) * 100 : null;
    $('#btc-summary').innerHTML = `${money(last.value)} <span>${last.live ? 'LIVE' : `на ${date(last.time)}`} · ${pct(change)} за период</span>`;
    const left = 52, right = 12, top = 14, bottom = 27;
    const width = rect.width - left - right, height = rect.height - top - bottom;
    if (width <= 0 || height <= 0) return;
    const values = rows.map(p => p.value);
    const min = Math.min(...values), max = Math.max(...values);
    const pad = (max - min) * .12 || max * .02 || 1;
    const lo = min - pad, hi = max + pad;
    const x = t => left + (t - first.time) / (last.time - first.time || 1) * width;
    const y = v => top + (hi - v) / (hi - lo) * height;
    ctx.font = '10px Segoe UI';
    ctx.fillStyle = '#70847f';
    ctx.strokeStyle = '#263536';
    for (let i = 0; i < 5; i++) {
      const yy = top + i * height / 4;
      ctx.beginPath(); ctx.moveTo(left, yy); ctx.lineTo(rect.width - right, yy); ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText(num(hi - (hi - lo) * i / 4, 0), left - 6, yy + 3);
    }
    for (let i = 0; i < 4; i++) {
      const t = first.time + (last.time - first.time) * i / 3;
      ctx.textAlign = i === 0 ? 'left' : i === 3 ? 'right' : 'center';
      ctx.fillText(date(t).replace(/ г\.$/, ''), x(t), rect.height - 4);
    }
    ctx.beginPath();
    rows.forEach((p, i) => i ? ctx.lineTo(x(p.time), y(p.value)) : ctx.moveTo(x(p.time), y(p.value)));
    ctx.lineTo(x(last.time), top + height); ctx.lineTo(x(first.time), top + height); ctx.closePath();
    const gradient = ctx.createLinearGradient(0, top, 0, top + height);
    gradient.addColorStop(0, 'rgba(166,227,203,.25)'); gradient.addColorStop(1, 'rgba(166,227,203,0)');
    ctx.fillStyle = gradient; ctx.fill();
    ctx.strokeStyle = '#a6e3cb'; ctx.lineWidth = 2; ctx.beginPath();
    rows.forEach((p, i) => i ? ctx.lineTo(x(p.time), y(p.value)) : ctx.moveTo(x(p.time), y(p.value)));
    ctx.stroke();
    if (last.live) { ctx.fillStyle = '#a6e3cb'; ctx.beginPath(); ctx.arc(x(last.time), y(last.value), 4, 0, Math.PI * 2); ctx.fill(); }
    const tip = wrap.querySelector('.tooltip');
    const idx = state.hover.overview;
    if (idx != null && rows[idx]) {
      const p = rows[idx], xx = x(p.time);
      ctx.strokeStyle = '#6b8580'; ctx.setLineDash([3,4]); ctx.beginPath(); ctx.moveTo(xx,top); ctx.lineTo(xx,top+height); ctx.stroke(); ctx.setLineDash([]);
      tip.innerHTML = `<b>${date(p.time)}</b><br>BTC: ${money(p.value)}${p.live ? ' · LIVE' : ''}`;
      tip.classList.remove('hidden'); tip.style.left = Math.min(Math.max(0,xx+12),rect.width-145)+'px'; tip.style.top='12px';
    } else tip.classList.add('hidden');
    canvas.onmousemove = e => {
      const time = first.time + (e.clientX - rect.left - left) / width * (last.time - first.time);
      let best = 0;
      for (let i=1;i<rows.length;i++) if (Math.abs(rows[i].time-time)<Math.abs(rows[best].time-time)) best=i;
      state.hover.overview=best; drawBtc();
    };
    canvas.onmouseleave = () => { state.hover.overview=null; drawBtc(); };
  }
  $$('#overview-mode button').forEach(button => button.addEventListener('click', () => {
    state.overviewMode = button.dataset.mode; state.hover.overview = null;
    $$('#overview-mode button').forEach(item => item.classList.toggle('active', item === button));
    const btc = state.overviewMode === 'btc';
    $('#overview-chart-title').textContent = btc ? 'Динамика Bitcoin' : 'Ликвидность и Bitcoin';
    $('#overview-chart-subtitle').textContent = btc ? 'Дневная цена BTC / USD' : 'GLI на дату доступности и BTC на ближайшую предшествующую неделю';
    $('#btc-summary').classList.toggle('hidden', !btc);
    $('#overview-legend').innerHTML = btc ? '<span><i class="mint"></i> BTC / USD</span>' : '<span><i class="mint"></i> GLI</span><span><i class="amber"></i> BTC / USD</span>';
    drawChart('overview');
  }));
  $$('#analogs-mode button').forEach(button => button.addEventListener('click', () => {
    state.analogsMode = button.dataset.mode;
    $$('#analogs-mode button').forEach(item => item.classList.toggle('active', item === button));
    $('#analogs-description').textContent = state.analogsMode === 'score'
      ? 'Оценка отличается не более чем на ±10 пунктов. Окна не пересекаются; при совпадении балла факторы могут различаться.'
      : 'Совпадают знаки DXY за 13 недель и роста GLI, а также условие роста US2 более 0,25 п.п. Окна не пересекаются.';
    render();
  }));

  // Match a date to the latest available weekly BTC observation, at most seven days old.
  function priceAt(series, time) {
    for (let i = series.length - 1; i >= 0; i--) {
      const row = series[i];
      const age = time - Date.parse(row.date);
      if (age >= 0 && age <= 7 * 86400000 && row.btc != null && Number(row.btc) > 0) {
        return Number(row.btc);
      }
    }
    return null;
  }
  function renderCorrelation() {
    const data = state.data || {};
    const series = data.series || [];
    const weeks = state.shift;
    const pairs = [];
    for (const point of data.gli || []) {
      if (point.dg == null || !Number.isFinite(Number(point.dg))) continue;
      const at = Date.parse(point.date);
      const start = weeks === 0 ? at - 13 * 7 * 86400000 : at;
      const end = weeks === 0 ? at : at + weeks * 7 * 86400000;
      const lastAvailable = series.length ? Date.parse(series[series.length - 1].date) : NaN;
      if (end > lastAvailable) continue;
      const a = priceAt(series, start);
      const b = priceAt(series, end);
      if (a != null && b != null) pairs.push([Number(point.dg), b / a - 1]);
    }
    let correlation = null;
    if (pairs.length >= 2) {
      const mx = pairs.reduce((sum, p) => sum + p[0], 0) / pairs.length;
      const my = pairs.reduce((sum, p) => sum + p[1], 0) / pairs.length;
      let xy = 0, xx = 0, yy = 0;
      for (const [x, y] of pairs) {
        xy += (x - mx) * (y - my);
        xx += (x - mx) ** 2;
        yy += (y - my) ** 2;
      }
      if (xx > 0 && yy > 0) correlation = xy / Math.sqrt(xx * yy);
    }
    const horizon = weeks === 0
      ? 'ретроспективной доходностью BTC за предыдущие 13 недель'
      : `форвардной доходностью BTC за ${weeks} недель после даты доступности`;
    $('#correlation').innerHTML = `<strong>Корреляция: ${num(correlation)}</strong>
      <span>Изменение GLI и ${horizon} · пар: ${pairs.length}. Все доступные данные; корреляция не является прогнозом.</span>`;
  }
  $$('#shift button').forEach(button => button.addEventListener('click', () => {
    state.shift = Number(button.dataset.weeks);
    state.hover.liquidity = null;
    $$('#shift button').forEach(item => item.classList.toggle('active', item === button));
    renderCorrelation();
    drawChart('liquidity');
  }));
  $$('.range[data-chart] button').forEach(b=>b.addEventListener('click',()=>{let holder=b.parentElement;holder.querySelectorAll('button').forEach(x=>x.classList.toggle('active',x===b));
    state.ranges[holder.dataset.chart]=b.dataset.range;
    state.hover[holder.dataset.chart]=null;
    drawChart(holder.dataset.chart)})); window.addEventListener('resize',drawCharts);
  function renderStatus(){const s=state.status||{};
    $$('.updated').forEach(e=>e.textContent=datetime(s.updated_at));
    $('#side-updated').textContent=s.updated_at?`Обновлено: ${datetime(s.updated_at)}`:'Данные еще не обновлялись';
    $('#side-mode').textContent=s.refreshing?'Обновление данных':s.updated_at?'Данные доступны':'Ожидание данных';$('.status-dot').classList.toggle('ok',!!s.updated_at);
    $('#ai-badge').textContent=s.ai_provider==='openrouter'?'AI · OPENROUTER':s.ai_provider==='openai'?'AI · OPENAI':s.ai_provider==='local'?'ЛОКАЛЬНЫЙ РЕЖИМ':s.ai_enabled?'AI · OPENAI':'ЛОКАЛЬНЫЙ РЕЖИМ';
    const failures = Object.entries(s.sources || {}).filter(([,v])=>v.startsWith('error:'));
    const alert = $('#source-alert');
    alert.classList.toggle('hidden', failures.length===0);
    alert.textContent = 'Не обновились ' + failures.map(([k])=>k.toUpperCase()).join(', ') +
      '. Сохранены предыдущие значения. Сверьте даты показателей.';
    $('#update-mode').textContent = s.auto ? 'АВТООБНОВЛЕНИЕ РАЗ В ЧАС' : 'РУЧНОЕ ОБНОВЛЕНИЕ';
    $('#refresh').disabled=!!s.refreshing;
    $('#refresh').innerHTML=s.refreshing?'<span>↻</span> Обновление...':'<span>↻</span> Обновить данные';
    const p=state.price||{};
    $('#top-price').textContent=money(p.price);$('.market-label i').classList.toggle('is-live', p.live === true);
    $('#price-status').textContent=p.live===true?'LIVE':p.price!=null?'СОХРАНЕНО':'НЕТ ДАННЫХ';
    $('#price-status').title=p.at?`Цена на ${datetime(p.at)}`:'';
    $('#price-at').textContent = p.at ? datetime(p.at) : '—';}
  async function loadOverview(){try{state.data=await api('/api/overview');
    $('#notice').classList.add('hidden');render()}catch(e){$('#notice').textContent='Не удалось загрузить аналитику: '+e.message;
    $('#notice').classList.remove('hidden')}}
  let polling=false;async function poll(){if(polling)return;polling=true;try{const [s,p]=await Promise.all([api('/api/status'),api('/api/price')]);
    const changed=s.updated_at!==state.lastUpdate;
    state.status=s;
    const priceChanged = JSON.stringify(state.price) !== JSON.stringify(p);
    state.price=p;
    renderStatus();
    if (priceChanged && state.data) drawChart('overview');
    if(changed||!state.data){await loadOverview(); if($('#notice').classList.contains('hidden'))state.lastUpdate=s.updated_at}}catch(e){state.price=null;
    $('#price-status').textContent='НЕТ СВЯЗИ';
    $('.market-label i').classList.remove('is-live');
    if(state.data)drawChart('overview');
    state.lastUpdate=undefined;
    $('#side-mode').textContent='Нет соединения';$('.status-dot').classList.remove('ok');
    $('#notice').textContent='Нет соединения с сервером. Проверьте подключение.';
    $('#notice').classList.remove('hidden')}finally{polling=false}}poll();setInterval(poll,1000);
  $('#refresh').addEventListener('click',async()=>{try{$('#refresh').disabled=true;await api('/api/refresh',{method:'POST'});await poll()}catch(e){$('#notice').textContent='Обновление: '+e.message;
    $('#notice').classList.remove('hidden');
    $('#refresh').disabled=false}});
  function renderHistory(){const r=state.reports;
    $('#history-count').textContent=r.length;
    $('#history').innerHTML=r.length?r.map(x=>`<button class="history-item" data-id="${esc(x.id)}"><b>${esc(x.question||'Обзор рынка')}</b><small>${datetime(x.created_at)} · ${x.mode==='openrouter'?'OpenRouter':x.mode==='openai'?'AI':'Локально'}</small></button>`).join(''):'<div class="empty">Здесь появятся ваши обзоры и ответы.</div>'; $$('#history .history-item').forEach(el=>el.addEventListener('click',()=>{const item=r.find(x=>String(x.id)===el.dataset.id);
    if(item)showReport(item)}));}
  function showReport(r){$('#chat').innerHTML=`${r.question?`<div class="message user"><span class="message-label">ВАШ ВОПРОС</span>${esc(r.question)}</div>`:''}<div class="message"><span class="message-label">${r.mode==='openrouter'?'OPENROUTER':r.mode==='openai'?'AI-АНАЛИТИК':'ЛОКАЛЬНЫЙ ОБЗОР'} · ${datetime(r.created_at)}</span>${esc(r.answer)}</div>`;}
  async function loadReports(){try{const x=await api('/api/reports');
    state.reports=Array.isArray(x)?x:(x.reports||[]);
    renderHistory()}catch{$('#history').innerHTML='<div class="empty">История сейчас недоступна.</div>'}}
  async function ask(question){if(state.busy)return;
    state.busy=true;
    $('#generate').disabled=true;
    $('#chat-form button').disabled=true;
    $('#chat').innerHTML='<div class="empty">Готовим ответ на основе доступных данных...</div>';try{const report=await api('/api/reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question})});showReport(report);
    $('#question').value='';await loadReports()}catch(e){$('#chat').innerHTML=`<div class="empty">Не удалось получить ответ: ${esc(e.message)}</div>`}finally{state.busy=false;
    $('#generate').disabled=false;
    $('#chat-form button').disabled=false}}
  $('#chat-form').addEventListener('submit',e=>{e.preventDefault();
    const q=$('#question').value.trim();
    if(q)ask(q)});
    $('#generate').addEventListener('click',()=>ask(''));loadReports();
})();


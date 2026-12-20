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
  const units = {dxy13:'лог-%', us2:'п.п.', baa:'п.п.', gli:'σ', cta:'баллы', nfci:'за 4 нед.', maxvol:'σ', btc_vol:'% годовых'};
  const signalValue = x => x.value == null ? '—' : `${val(x.value)} ${units[x.id] || ''}`;
  function tickDate(t,span) {
    const dt = new Date(t);
    const opts = span > 1100 ? {year:'numeric'} : span > 150 ? {month:'short',year:'2-digit'} : {day:'numeric',month:'short'};
    return dt.toLocaleDateString('ru-RU',{...opts,timeZone:'UTC'}).replace(' г.','').replace('.','');
  }
  const translate = v => ({bullish:'Позитивный',bearish:'Негативный',neutral:'Нейтральный',positive:'Позитивный',negative:'Негативный',high:'Высокий',low:'Низкий',medium:'Умеренный',risk_on:'Risk-on',risk_off:'Risk-off',unknown:'Нет данных'}[String(v||'').toLowerCase()] || val(v));
  async function api(url, opts) { const r=await fetch(url,opts); if(!r.ok){let msg='Ошибка сервера';try{const x=await r.json();msg=x.detail||x.error||msg}catch{} throw new Error(typeof msg==='string'?msg:'Ошибка сервера');} return r.json(); }
  function showPage(){let name=location.hash.slice(1)||'overview'; if(!['overview','signals','liquidity','analogs','analyst'].includes(name)) name='overview'; $$('.page').forEach(e=>e.classList.toggle('hidden',e.id!==name)); $$('#nav a').forEach(e=>e.classList.toggle('active',e.dataset.page===name)); document.title = 'MacroBTC · ' + $('#nav .active').title;
    window.scrollTo(0,0);
    requestAnimationFrame(()=>{
      drawCharts();
      if(name==='analyst') $('#chat').scrollTop=$('#chat').scrollHeight;
    });
  }
  window.addEventListener('hashchange',showPage); showPage();
  function metric(label,value,detail){return `<div class="metric"><div class="metric-label">${label}</div><div class="metric-value">${value}</div><div class="metric-detail">${detail}</div></div>`;}
  function table(headers,rows){return `<div class="table-scroll"><table class="data-table"><thead><tr>${headers.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;}
  function signed(value) {
    return value == null ? '—' : `<span class="${value<0?'negative':'positive'}">${pct(value)}</span>`;
  }
  function spark(values) {
    const nums=values.filter(Number.isFinite);
    if(nums.length<2) return '';
    const low=Math.min(...nums), spread=Math.max(...nums)-low||1;
    const points=nums.map((v,i)=>[1+i*88/(nums.length-1),27-(v-low)*24/spread].join(',')).join(' ');
    return `<svg viewBox="0 0 90 30" class="spark" aria-hidden="true"><polyline points="${points}" fill="none" stroke="${nums.at(-1)>=nums[0]?'#108162':'#c84636'}" stroke-width="1.7" stroke-linejoin="round"/></svg>`;
  }
  function renderDesk(d){
    const s=d.summary;
    const score=s.score;
    const risk=score==null?'':score<40?'negative':score>=70?'positive':'';
    $('#macro-snapshot').innerHTML=`
      <div class="scoreline"><strong>${num(score,1)}</strong><small>/ 100</small><span class="${risk}">${esc(s.regime)}</span></div>
      <div class="scale" aria-hidden="true">${Array.from({length:36},(_,i)=>`<i class="${i<Math.round(score*.36)?risk+' filled':''}"></i>`).join('')}</div>
      <div class="asof-row"><span>${date(s.as_of)}</span><span>Риск BTC · ${esc(s.risk).toLowerCase()}</span></div>`;
    const good=d.signals.filter(x=>x.score!=null && x.score>=75).length;
    const risks=d.signals.filter(x=>x.score!=null && x.score<=25).length;
    $('#signals-text').textContent=score==null?'Пока мало данных для оценки.':
      `На ${date(s.as_of)} оценка Bitcoin составляет ${num(score,1)} из 100. Благоприятных факторов — ${good}, факторов риска — ${risks}. При оценке ниже 40 фон считается напряжённым, от 70 — благоприятным.`;
    $('#score-text').textContent=score==null?'Пока мало данных для оценки.':`Благоприятных факторов — ${good} из ${s.available_signals}. Чем выше балл, тем больше условий поддерживают Bitcoin.`;
    const recent=d.series.slice(-14);
    const factors=[['DXY','Индекс доллара','dxy','dxy13'],['US 2Y','Облигации США','dgs2','us2'],['GLI','Ликвидность','dg','gli'],['NFCI','Финансовые условия','nfci','nfci']];
    $('#market-rows').innerHTML=factors.map(([name,desc,key,id])=>{
      const points=key==='dg'? d.gli.slice(-4).map(x=>x.gli) : recent.map(x=>x[key]);
      const value=key==='dg'?d.gli.at(-1)?.gli:recent.at(-1)?.[key];
      const at=key==='dg'?d.gli.at(-1)?.date:d.signals.find(x=>x.id===id)?.as_of;
      return `<div class="market-row"><div><b>${name}</b><small>${desc}</small></div>${spark(points)}<div><b>${num(value,key==='nfci'?3:2)}${key==='dgs2'&&value!=null?'%':''}</b><small>${at?date(at).split(' ').slice(0,2).join(' '):'—'}</small></div></div>`;
    }).join('');
    $('#analog-preview').innerHTML=table(['Горизонт','Случаев','Медианная доходность','Доля роста','Худшая просадка'],
      d.analogs.map(x=>`<tr><td>${x.weeks} нед.</td><td>${x.count}</td><td>${signed(x.median_return)}</td><td>${x.positive_share==null?'—':num(x.positive_share)+'%'}</td><td>${signed(x.worst_drawdown)}</td></tr>`));
  }
  function updateQuote(){
    markets.status(state.data,state.price);
    const daily=markets.series(state.data);
    const q=markets.quote(state.price);
    if(!daily?.length){
      $('#btc-summary').innerHTML='<strong>'+markets.dollars(q.price)+'</strong>';
      $('#period-returns').replaceChildren();
      return;
    }
    const live=q.live, last=daily.at(-1);
    const value=live?q.price:last.btc;
    const end=Date.parse(live && q.at ? q.at.slice(0,10) : last.date);
    const change=days=>{
      const start=days==='all'?daily[0]:daily.findLast(p=>p.date<=new Date(end-days*86400000).toISOString().slice(0,10));
      return start?.btc?(value/start.btc-1)*100:null;
    };
    const range=state.ranges.overview;
    const horizon={30:'за 30 дней',90:'за 90 дней',180:'за 180 дней',365:'за год',all:'за все время'};
    $('#btc-summary').innerHTML=`<strong>${markets.dollars(value)}</strong><div>${signed(change(range))} ${horizon[range]}</div>`;
    $('#period-returns').innerHTML=[[7,'Неделя'],[30,'Месяц'],[90,'Квартал'],[180,'Полгода'],[365,'Год']].map(([n,label])=>
      `<div><small>${label}</small>${signed(change(n))}</div>`).join('');
  }
  function render(){const d=state.data;
    if(!d)return;
    const s=d.summary||{}, signals=d.signals||[], gli=d.gli||[], latest=gli.at(-1)||{};
    renderDesk(d);updateQuote();
    $('#liquidity-metrics').innerHTML=metric('Индекс GLI',num(latest.gli),'Последнее значение')+metric('Доступность GLI',date(latest.date),'Месяц закрыт за 20 дней до этой даты')+metric('Bitcoin / USD',money(s.btc),`Недельный срез · ${date(s.as_of)}`)+metric('Фаза GLI',val(latest.phase),'Последняя доступная фаза');
    const names={dg:'Изменение за 6 мес.',cb:'Центробанки',psl:'Частный сектор',xb:'Потоки капитала',spr:'Денежные спреды'};
    $('#components').innerHTML=Object.entries(names).map(([k,n])=>`<div class="component"><h3>${n} · ${k.toUpperCase()}</h3><strong>${num(latest[k])}</strong><p>Последнее доступное значение · ${date(latest.date)}</p></div>`).join('');
    const labels={
      dxy13:['Сила доллара · DXY','Рост доллара за 13 недель снижает балл. Здесь показано изменение по логарифмической шкале.'],
      us2:['Доходность двухлетних облигаций США','Балл снижается, когда доходность за 13 недель растёт больше чем на 0,25 процентного пункта.'],
      gli:['Глобальная ликвидность · GLI','Рост за полгода даёт 100 баллов. Знак σ показывает, в каких единицах измеряется отклонение от нормы.'],
      cta:['Тренд Bitcoin','Сравниваем цену со средними за 22, 66, 200 и 252 дня. Чем больше средних ниже цены, тем выше балл.'],
      nfci:['Доступность денег в США · NFCI','Рост индекса за четыре недели означает, что финансирование стало менее доступным.'],
      baa:['Стоимость займов для компаний · Baa','Если разрыв между доходностью корпоративных и государственных облигаций растёт, риски повышаются.'],
      maxvol:['Стресс на финансовых рынках','Берём самое сильное отклонение от нормы среди рынков. Выше двух стандартных отклонений (σ) — риск.'],
      btc_vol:['Колебания цены Bitcoin','Считаем колебания за 30 дней в пересчёте на год. Риск высокий, когда показатель попадает в верхние 20% своей истории.']
    };
    $('#signals-table').innerHTML=signals.length?table(['Индикатор','Значение','Состояние','Оценка','Дата'],signals.map(x=>`<tr><td>${esc(labels[x.id]?.[0]||x.name)}<small>${esc(labels[x.id]?.[1]||x.description)}</small></td><td>${signalValue(x)}</td><td><span class="pill ${x.status==='Риск'?'risk':x.status==='Благоприятно'?'positive':'neutral'}">${translate(x.status)}</span></td><td>${num(x.score)}</td><td>${date(x.as_of)}</td></tr>`)):'<div class="empty">Нет доступных сигналов</div>';
    $('#effectiveness').innerHTML=table(['Индикатор','5 лет · медиана','Доля роста','Недель','Вся история · медиана','Доля роста','Недель'],
      (d.effectiveness||[]).map(x=>`<tr><td>${esc(labels[x.id]?.[0]||x.name)}</td>${[x.recent,x.long].map(row=>
        `<td>${signed(row.median_return)}</td><td>${row.positive_share==null?'—':num(row.positive_share)+'%'}</td><td>${row.count}</td>`).join('')}</tr>`));
    const a=(state.analogsMode === 'factors' ? d.factor_analogs : d.analogs)||[]; $('#analogs-table').innerHTML=a.length?table(['Горизонт','Наблюдений','Медианная доходность','Положительных','Худшая просадка','Примеры'],a.map(x=>`<tr><td>${num(x.weeks,0)} нед.</td><td>${num(x.count,0)}</td><td>${signed(x.median_return)}</td><td>${x.positive_share==null?'—':num(x.positive_share)+'%'}</td><td>${signed(x.worst_drawdown)}</td><td>${(x.examples||[]).map(e=>`${date(e.date)}: ${pct(e.return)}`).join('<br>')||'—'}</td></tr>`)):'<div class="empty">Недостаточно данных для поиска аналогов</div>';
    const quarter=a.find(row=>row.weeks===13);
    $('#analogs-text').textContent=quarter?.count
      ? `За 13 недель Bitcoin вырос в ${num(quarter.positive_share,1)}% похожих случаев. Медианное изменение цены составило ${pct(quarter.median_return)}. Всего наблюдений — ${quarter.count}. Прошлые результаты не гарантируют будущих.`
      : 'За 13 недель пока недостаточно наблюдений.';
    $$('.data-table').forEach(t=>{
      const labels = [...t.querySelectorAll('th')].map(th=>th.textContent);
      t.querySelectorAll('td').forEach(td=>td.dataset.label=labels[td.cellIndex]);
    });
    renderCorrelation();
    drawCharts();
  }
  document.fonts.ready.then(()=>drawCharts());
  function drawCharts(){['overview','liquidity'].forEach(drawChart)}
  function drawChart(id){if (id === 'overview' && state.overviewMode === 'btc') return drawBtc();
    const canvas=$(`#${id}-chart`); if(!canvas||!canvas.offsetWidth)return; const d=state.data||{};
    const asset=id==='overview'?markets.symbol:'BTC';
    const series=id==='overview'?markets.series(d):d.series||[];
    const g=(d.gli||[]).filter(point=>id!=='overview'||point.date>=series[0]?.date);
    let rows = g.map(point => {
      const shift = id === 'liquidity' ? state.shift : 0;
      const target = Date.parse(point.date) + shift * 7 * 86400000;
      const targetDate = new Date(target).toISOString().slice(0, 10);
      const btc = priceAt(series, target);
      return {date: targetDate, sourceDate: point.date, gli: point.gli, btc};
    }); if(!rows.length && id==='liquidity')rows=series.map(x=>({date:x.date,btc:x.btc,gli:null})); const n=state.ranges[id]; if(n!=='all'&&rows.length){let end=new Date(rows.at(-1).date).getTime(), start=end-Number(n)*86400000;rows=rows.filter(x=>new Date(x.date).getTime()>=start);} rows=rows.filter(x=>x.gli!=null||x.btc!=null); const wrap=canvas.parentElement;
    wrap.querySelector('.chart-empty').classList.toggle('hidden',rows.length>1);
    const rect=canvas.getBoundingClientRect(), ratio=window.devicePixelRatio||1;
    canvas.width=rect.width*ratio;
    canvas.height=rect.height*ratio;
    const ctx=canvas.getContext('2d');
    ctx.scale(ratio,ratio);
    let w=rect.width,h=rect.height,p={l:39,r:62,t:14,b:27},cw=w-p.l-p.r,ch=h-p.t-p.b; if(rows.length<2||cw<20){wrap.querySelector('.tooltip').classList.add('hidden');return;}
    const ext=k=>{const values=rows.map(x=>Number(x[k])).filter((v,i)=>rows[i][k]!=null&&Number.isFinite(v));
    if(!values.length)return [0,1];
    let lo=Math.min(...values),hi=Math.max(...values), pad=(hi-lo)*.12||Math.abs(hi)*.02||1;
    return [lo-pad,hi+pad]};
    const eg=ext('gli'),eb=ext('btc');
    const x=i=>p.l+i*cw/(rows.length-1),y=(v,e)=>p.t+(e[1]-v)*ch/(e[1]-e[0]);
    ctx.font='12px Manrope, Segoe UI';
    ctx.fillStyle='#707574';
    ctx.strokeStyle='#e4e6e5';
    ctx.lineWidth=1;for(let i=0;i<5;i++){let yy=p.t+i*ch/4;
    ctx.beginPath();
    ctx.moveTo(p.l,yy);
    ctx.lineTo(w-p.r,yy);
    ctx.stroke();
    ctx.textAlign='right';
    ctx.fillText(num(eg[1]-(eg[1]-eg[0])*i/4,1),p.l-7,yy+3);
    ctx.textAlign='left';
    ctx.fillText(num(eb[1]-(eb[1]-eb[0])*i/4,eb[1]<1?5:eb[1]<100?2:0),w-p.r+6,yy+3)}
    const ticks=Math.min(rows.length,cw<280?2:4); for(let i=0;i<ticks;i++){let ix=Math.round(i*(rows.length-1)/(ticks-1));
    ctx.textAlign=i===0?'left':i===ticks-1?'right':'center';
    ctx.fillText(tickDate(rows[ix].date,rows.length*30),x(ix),h-4)}
    function line(k,e,color){ctx.strokeStyle=color;
    ctx.lineWidth=1.8;
    ctx.beginPath();
    let started=false;rows.forEach((v,i)=>{if(v[k]==null){started=false;return}const xx=x(i),yy=y(Number(v[k]),e);
    if(!started){ctx.moveTo(xx,yy);started=true}else ctx.lineTo(xx,yy)});
    ctx.stroke()}line('gli',eg,'#087f78');line('btc',eb,'#e45b1a');
    let idx=state.hover[id];
    const tip=wrap.querySelector('.tooltip');
    if(idx!=null&&rows[idx]){let row=rows[idx],xx=x(idx);
    ctx.strokeStyle='#6b8580';
    ctx.setLineDash([3,4]);
    ctx.beginPath();
    ctx.moveTo(xx,p.t);
    ctx.lineTo(xx,p.t+ch);
    ctx.stroke();
    ctx.setLineDash([]);[['gli',eg,'#087f78'],['btc',eb,'#e45b1a']].forEach(([k,e,c])=>{if(row[k]!=null){ctx.fillStyle=c;
    ctx.beginPath();
    ctx.arc(xx,y(row[k],e),3,0,Math.PI*2);
    ctx.fill()}});
    tip.innerHTML=`<b>${date(row.date)}</b><br>GLI: ${num(row.gli)}${row.sourceDate && row.sourceDate !== row.date ? ` (${date(row.sourceDate)})` : ''}<br>${asset}: ${markets.dollars(row.btc)}`;
    tip.classList.remove('hidden');
    tip.style.left=Math.min(Math.max(0,xx+12),w-145)+'px';
    tip.style.top='12px'}else tip.classList.add('hidden');
    canvas.onpointermove=e=>{let xx=e.clientX-canvas.getBoundingClientRect().left;
    state.hover[id]=Math.max(0,Math.min(rows.length-1,Math.round((xx-p.l)/cw*(rows.length-1))));
    drawChart(id)};
    canvas.onpointerleave=()=>{state.hover[id]=null;
    drawChart(id)};
  }


  function drawBtc() {
    const canvas = $('#overview-chart');
    if (!canvas || !canvas.offsetWidth) return;
    const daily = markets.series(state.data);
    let rows = daily.map(p => ({time: Date.parse(p.date), value: Number(p.btc)}))
      .filter(p => Number.isFinite(p.time)).sort ( (a, b) => a.time - b.time );
    const live = markets.quote(state.price);
    if (live.live === true && live.price != null && live.at && Number.isFinite(Date.parse(live.at))) {
      const point = {time: Date.parse(live.at), value: Number(live.price), live: true};
      if (Number.isFinite(point.value) && (!rows.length || point.time >= rows[rows.length - 1].time)) rows.push(point);
    }
    const range = state.ranges.overview;
    if (range !== 'all' && rows.length) {
      const start = (Math.floor(rows.at(-1).time / 86400000) - Number(range)) * 86400000;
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
    if (rows.length < 2) {wrap.querySelector('.tooltip').classList.add('hidden'); return;}
    const first = rows[0], last = rows[rows.length - 1];
    const left = 58, right = 12, top = 14, bottom = 27;
    const width = rect.width - left - right, height = rect.height - top - bottom;
    if (width <= 0 || height <= 0) return;
    const values = rows.map(p => p.value);
    const min = Math.min(...values), max = Math.max(...values);
    const pad = (max - min) * .08 || max * .02 || 1;
    const lo = min - pad, hi = max + pad;
    const x = t => left + (t - first.time) / (last.time - first.time || 1) * width;
    const y = v => top + (hi - v) / (hi - lo) * height;
    ctx.font = '12px Manrope, Segoe UI';
    ctx.fillStyle = '#707574';
    ctx.strokeStyle = '#e4e6e5';
    const raw = (hi-lo)/5;
    const base = 10 ** Math.floor(Math.log10(raw));
    const step = [1,1.5,2,2.5,3,4,5,7.5,10].find(n=>n*base>=raw)*base;
    for (let v = Math.max(0,Math.ceil(lo/step))*step; v <= hi; v += step) {
      const yy = y(v);
      ctx.beginPath(); ctx.moveTo(left, yy); ctx.lineTo(rect.width - right, yy); ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText(num(v,5), left - 6, yy + 3);
    }
    const ticks = width < 330 ? 3 : 5;
    for (let i = 0; i < ticks; i++) {
      const t = first.time + (last.time - first.time) * i / (ticks-1);
      ctx.textAlign = i === 0 ? 'left' : i === ticks-1 ? 'right' : 'center';
      ctx.fillText(tickDate(t,(last.time-first.time)/86400000), x(t), rect.height - 4);
    }
    ctx.beginPath();
    rows.forEach((p, i) => i ? ctx.lineTo(x(p.time), y(p.value)) : ctx.moveTo(x(p.time), y(p.value)));
    ctx.lineTo(x(last.time), top + height); ctx.lineTo(x(first.time), top + height); ctx.closePath();
    const gradient = ctx.createLinearGradient(0, top, 0, top + height);
    gradient.addColorStop(0, markets.color+'36'); gradient.addColorStop(1, markets.color+'00');
    ctx.fillStyle = gradient; ctx.fill();
    ctx.strokeStyle = markets.color; ctx.lineWidth = 2.15; ctx.lineJoin='round'; ctx.beginPath();
    rows.forEach((p, i) => i ? ctx.lineTo(x(p.time), y(p.value)) : ctx.moveTo(x(p.time), y(p.value)));
    ctx.stroke();
    if (last.live) {
      ctx.fillStyle = markets.color+'32';
      ctx.beginPath(); ctx.arc(x(last.time),y(last.value),8,0,Math.PI*2);ctx.fill();
      ctx.fillStyle = markets.color; ctx.beginPath(); ctx.arc(x(last.time), y(last.value), 4, 0, Math.PI * 2); ctx.fill(); }
    const tip = wrap.querySelector('.tooltip');
    const idx = state.hover.overview;
    if (idx != null && rows[idx]) {
      const p = rows[idx], xx = x(p.time);
      ctx.fillStyle='#242524';ctx.beginPath();ctx.arc(xx,y(p.value),4,0,Math.PI*2);ctx.fill();
      ctx.strokeStyle = '#6b8580'; ctx.setLineDash([3,4]); ctx.beginPath(); ctx.moveTo(xx,top); ctx.lineTo(xx,top+height); ctx.stroke(); ctx.setLineDash([]);
      tip.innerHTML = `<b>${date(p.time)}</b><br>${markets.symbol}: ${markets.dollars(p.value)}${p.live ? ' · LIVE' : ''}`;
      tip.classList.remove('hidden'); tip.style.left = Math.min(Math.max(0,xx+12),rect.width-145)+'px'; tip.style.top='12px';
    } else tip.classList.add('hidden');
    canvas.onpointermove = e => {
      const time = first.time + (e.clientX - rect.left - left) / width * (last.time - first.time);
      let best = 0;
      for (let i=1;i<rows.length;i++) if (Math.abs(rows[i].time-time)<Math.abs(rows[best].time-time)) best=i;
      state.hover.overview=best; drawBtc();
    };
    canvas.onpointerleave = () => { state.hover.overview=null; drawBtc(); };
  }
  function legend(){
    $('#overview-legend').innerHTML = `<span><i class="mint"></i> Ликвидность (GLI) · слева</span><span><i class="amber"></i> ${markets.symbol} · справа</span>`;
  }
  markets.setup(()=>{
    state.hover.overview=null;
    legend();
    updateQuote();
    drawChart('overview');
  });
  $$('#overview-mode button').forEach(button => button.addEventListener('click', () => {
    state.overviewMode = button.dataset.mode; state.hover.overview = null;
    $$('#overview-mode button').forEach(item => item.classList.toggle('active', item === button));
    const btc = state.overviewMode === 'btc';
    const month = $('#overview [data-range="30"]');
    month.disabled = !btc;
    if (!btc && state.ranges.overview === '30') $('#overview [data-range="90"]').click();
    $('#overview-legend').hidden = btc;
    legend();
    drawChart('overview');
  }));
  $$('#analogs-mode button').forEach(button => button.addEventListener('click', () => {
    state.analogsMode = button.dataset.mode;
    $$('#analogs-mode button').forEach(item => item.classList.toggle('active', item === button));
    $('#analogs-description').textContent = state.analogsMode === 'score'
      ? 'Берём недели, когда общая оценка отличалась от сегодняшней максимум на 10 баллов. Периоды одной длины не пересекаются.'
      : 'Ищем недели с такими же сигналами по доллару, глобальной ликвидности и доходности облигаций США.';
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
      ? 'предыдущие 13 недель'
      : `следующие ${weeks} недель`;
    const meaning=correlation==null?'Недостаточно данных.':Math.abs(correlation)<.2?'Значение близко к нулю, выраженной линейной связи нет.':correlation>0?'Связь положительная.':'Связь отрицательная.';
    $('#correlation').innerHTML = `<strong>Корреляция: ${num(correlation)}</strong>
      <span>${meaning} Сравнение изменения GLI с доходностью Bitcoin за ${horizon} охватывает ${pairs.length} пар за всю историю.</span>`;
  }
  $$('#shift button').forEach(button => button.addEventListener('click', () => {
    state.shift = Number(button.dataset.weeks);
    state.hover.liquidity = null;
    $$('#shift button').forEach(item => item.classList.toggle('active', item === button));
    renderCorrelation();
    drawChart('liquidity');
  }));
  $$('.range[data-chart] button').forEach(b=>b.addEventListener('click',()=>{let holder=b.parentElement;holder.querySelectorAll('button').forEach(x=>x.classList.toggle('active',x===b));
    state.ranges[holder.dataset.chart]=b.dataset.range;updateQuote();
    state.hover[holder.dataset.chart]=null;
    drawChart(holder.dataset.chart)})); window.addEventListener('resize',drawCharts);
  function renderStatus(){const s=state.status||{};
    $$('.updated').forEach(e=>e.textContent=datetime(s.updated_at));
    $('#side-updated').textContent=s.updated_at?`Макроданные · ${new Date(s.updated_at).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}`:'Данные еще не обновлялись';
    $('#side-updated').title=datetime(s.updated_at);
    $('#ai-badge').textContent=s.ai_provider==='openrouter'?'AI · OpenRouter':s.ai_provider==='openai'?'AI · OPENAI':s.ai_provider==='local'?'Локальный режим':s.ai_enabled?'AI · OPENAI':'Локальный режим';
    const failures = Object.entries(s.sources || {}).filter(([,v])=>v.startsWith('error:'));
    const alert = $('#source-alert');
    const info = $('#source-info');
    info.classList.toggle('hidden', !failures.length);
    info.textContent = 'Без обновления · ' + failures.length;
    if (!failures.length && alert.matches(':popover-open')) alert.hidePopover();
    alert.textContent = 'Не обновились ' + failures.map(([k])=>({dgs2:'ставка США 2Y',nfci:'NFCI',baa10y:'спред Baa'}[k]||k.toUpperCase())).join(', ') +
      '. Сохранены предыдущие значения. Сверьте даты показателей.';
    $('#update-mode').textContent = s.auto ? 'Автообновление раз в час' : 'Ручное обновление';
    $('#refresh').disabled=!!s.refreshing;
    if ($('#refresh-label')) $('#refresh-label').textContent=s.refreshing?'Обновление…':'Обновить';
    const p=state.price||{};
    $('#top-price').textContent=money(p.price);markets.syncBitcoin(p);$('.market-label i').classList.toggle('is-live', p.live === true);
    $('#price-status').textContent=p.live===true?'LIVE':p.price!=null?'СОХРАНЕНО':'НЕТ ДАННЫХ';
    $('#price-status').title=p.at?`Цена на ${datetime(p.at)}`:'';
    $('.market-ticker').title = p.at ? 'Цена на '+datetime(p.at) : 'Нет данных';}
  async function loadOverview(){try{state.data=await api('/api/overview');
    $('#notice').classList.add('hidden');render()}catch(e){$('#notice').textContent='Не удалось загрузить аналитику: '+e.message;
    $('#notice').classList.remove('hidden')}}
  let polling=false;async function poll(){if(polling)return;polling=true;try{const [s,p]=await Promise.all([api('/api/status'),api('/api/price')]);
    const changed=s.updated_at!==state.lastUpdate;
    state.status=s;
    const priceChanged = JSON.stringify(state.price) !== JSON.stringify(p);
    state.price=p;
    renderStatus();
    if (priceChanged && state.data && markets.symbol==='BTC') {updateQuote(); drawChart('overview');}
    if(changed||!state.data){await loadOverview(); if($('#notice').classList.contains('hidden'))state.lastUpdate=s.updated_at}}catch(e){state.price=null;
    $('#price-status').textContent='НЕТ СВЯЗИ';$('#top-price').textContent='—';markets.syncBitcoin({});
    $('.market-label i').classList.remove('is-live');
    if(state.data){updateQuote();drawChart('overview');}
    state.lastUpdate=undefined;
    $('#notice').textContent='Нет соединения с сервером. Проверьте подключение.';
    $('#notice').classList.remove('hidden')}finally{polling=false}}poll();setInterval(poll,1000);
  $('#refresh').addEventListener('click',async()=>{try{$('#refresh').disabled=true;markets.refresh();await api('/api/refresh',{method:'POST'});await poll()}catch(e){$('#notice').textContent='Обновление: '+e.message;
    $('#notice').classList.remove('hidden');
    $('#refresh').disabled=false}});
  // Each report row is one exchange; thread_id groups exchanges into conversations.
  let currentThread=null, draft=null, historyLoading=true;
  function threads(){
    const groups=new Map();
    state.reports.forEach(row=>{const id=String(row.thread_id);if(!groups.has(id))groups.set(id,[]);groups.get(id).push(row)});
    return groups;
  }
  function controls(){
    const disabled=state.busy||historyLoading;
    $('#generate').disabled=disabled; $('#new-chat').disabled=disabled;
    $('#question').disabled=disabled; $('#chat-form button').disabled=disabled;
    $$('#history button').forEach(button=>button.disabled=disabled);
  }
  function renderHistory(){
    const groups=threads(); $('#history-count').textContent=groups.size;
    $('#history').innerHTML=groups.size?[...groups].map(([id,rows])=>{
      const first=rows[rows.length-1], latest=rows[0];
      return `<button type="button" class="history-item${id===currentThread?' active':''}" data-thread="${esc(id)}" ${id===currentThread?'aria-current="true"':''}><b>${esc(first.question||'Обзор рынка')}</b><small>${esc(datetime(latest.created_at))} · ответов: ${rows.length}</small></button>`;
    }).join(''):'<div class="empty">Здесь появятся ваши диалоги и обзоры.</div>';
    $$('#history .history-item').forEach(el=>el.addEventListener('click',()=>{
      if(state.busy)return;
      currentThread=el.dataset.thread;draft=null;renderChat();renderHistory();
      if(window.innerWidth<=800) $('.chat-card').scrollIntoView({block:'start'});
    })); controls();
  }
  function answerMarkup(value){
    // Escape before introducing the only supported inline markup.
    return esc(value).split(/\n\s*\n/).map(p=>`<p>${p.replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/\n/g,'<br>')}</p>`).join('');
  }
  function userMessage(question){return `<div class="message user"><span class="message-label">${question?'Вы':'Запрос обзора'}</span>${question?esc(question):'Обзор рынка'}</div>`;}
  function renderChat(){
    const rows=currentThread?(threads().get(currentThread)||[]).slice().reverse():[];
    let html=rows.map(r=>`${userMessage(r.question)}<div class="message assistant"><span class="message-label">${r.mode==='openrouter'?'OpenRouter':r.mode==='openai'?'AI-аналитик':'Локальная сводка'} · ${esc(datetime(r.created_at))}</span><div class="message-body">${answerMarkup(r.answer)}</div></div>`).join('');
    if(draft){html+=userMessage(draft.symbol?'['+draft.symbol+'] '+draft.question:draft.question);html+=state.busy?'<div class="message pending" role="status"><span class="message-label">AI-аналитик</span>Готовлю ответ<span class="typing-dots">...</span></div>':`<div class="message chat-error" role="alert">Не удалось получить ответ: ${esc(draft.error)} <button type="button" id="retry-answer">Повторить</button></div>`;}
    $('#chat').innerHTML=html||'<div class="chat-welcome"><h3>Что разберём?</h3><p>Спросите, как изменилась цена за сутки или почему у Bitcoin такая оценка.</p></div>';
    const retry=$('#retry-answer');if(retry)retry.addEventListener('click',()=>sendDraft());
    const chat=$('#chat');chat.scrollTop=chat.scrollHeight;
  }
  async function loadReports(){
    historyLoading=true;controls();
    try{const x=await api('/api/reports');state.reports=Array.isArray(x)?x:[];
      if(!currentThread&&state.reports.length)currentThread=String(state.reports[0].thread_id);
      renderChat();renderHistory();
    }catch{ $('#history').innerHTML='<div class="empty">История сейчас недоступна. <button type="button" id="retry-history">Повторить</button></div>';$('#retry-history').addEventListener('click',loadReports); }
    finally{historyLoading=false;controls()}
  }
  async function sendDraft(){
    if(state.busy||!draft)return;
    state.busy=true;controls();renderChat();
    const body={question:draft.question};if(draft.threadId)body.thread_id=draft.threadId;
    if(draft.symbol)body.symbol=draft.symbol;
    try{const row=await api('/api/reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      state.reports.unshift(row);currentThread=String(row.thread_id);draft=null;
    }catch(e){draft.error=e.message;}
    finally{state.busy=false;renderChat();renderHistory();controls();if(window.innerWidth>700&&$('#question').offsetWidth) $("#question").focus({preventScroll:true});}
  }
  function ask(question,newThread=false){
    if(state.busy||historyLoading)return;
    if(newThread)currentThread=null;
    const symbol=question && markets.symbol!=='BTC' ? markets.symbol : null;
    draft={question,symbol,threadId:newThread?null:currentThread,error:''};
    $('#question').value='';sendDraft();
  }
  $('#question').maxLength=1200;
  $('#chat-form').addEventListener('submit',e=>{e.preventDefault();const q=$('#question').value.trim();if(q)ask(q)});
  $('#new-chat').addEventListener('click',()=>{if(state.busy)return;currentThread=null;draft=null;$('#question').value='';renderChat();renderHistory();$('#question').focus()});
  $('#generate').addEventListener('click',()=>ask('',true));loadReports();
})();

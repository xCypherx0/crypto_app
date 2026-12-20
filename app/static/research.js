// SVG paths keep gaps where a source did not publish an observation.
function createResearch({state, num, date, pct, esc, table, metric, money, signed, tickDate}) {
  const $ = selector => document.querySelector(selector);
  const fields = {
    score:['Общая оценка',''], dxy13:['Доллар · 13 нед.','лог-%'], us2:['Ставка 2Y · 13 нед.','п.п.'],
    gli:['GLI · 6 мес.','σ'], cta:['Тренд BTC',''], nfci:['NFCI · 4 нед.',''],
    baa:['Спред Baa · 13 нед.','п.п.'], maxvol:['Стресс рынков','σ'], btc_vol:['Волатильность BTC','%']
  };
  const labels = {dg:'Изменение за 6 мес.', cb:'Центробанки', psl:'Частный сектор', xb:'Потоки капитала', spr:'Спреды'};
  const view = {field:'score', span:52, sample:'recent', period:13, outcome:'return'};
  const fmt = (value,key) => value==null?'—':(num(value,key==='nfci'?3:2)+' '+fields[key][1]).trim();
  const share = v => v==null?'—':num(v,1)+'%';
  const empty = '<div class="empty">Недостаточно данных</div>';
  const last = () => state.data.signal_history || [];
  const windows = () => (state.analogsMode==='score'?state.data.analogs:state.data.factor_analogs)||[];
  const observations = period => state.data.observations?.[state.analogsMode]?.[period]||[];
  const points = key => last().slice(-view.span).map(row=>({date:row.date,value:row[key]}));
  function path(rows,x,y) {
    return rows.map((p,i)=>Number.isFinite(p.value)
      ? (Number.isFinite(rows[i-1]?.value)?'L':'M')+x(i).toFixed(2)+' '+y(p.value).toFixed(2)
      : '').join('');
  }

  function mini(rows,color='#777fdb') {
    const values=rows.map(p=>p.value).filter(Number.isFinite);
    if(values.length<2)return '<span>—</span>';
    const low=Math.min(...values), spread=Math.max(...values)-low;
    const d=path(rows,i=>2+i*116/(rows.length-1),v=>spread?33-(v-low)*30/spread:18);
    return `<svg class="trend" viewBox="0 0 120 36" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" stroke="${color}" vector-effect="non-scaling-stroke" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }

  function scale(values,score,bars) {
    if(score) return [0,100,20];
    const lo=bars?Math.min(0,...values):Math.min(...values);
    const hi=bars?Math.max(0,...values):Math.max(...values);
    if(hi===lo) return [lo-1,hi+1,.5];
    const step0=(hi-lo)/5, power=10**Math.floor(Math.log10(step0));
    const step=[1,1.5,2,2.5,3,4,5,7.5,10].find(n=>n*power>=step0)*power;
    return [Math.floor(lo/step)*step,Math.ceil(hi/step)*step,step];
  }

  // Each bar represents one independent historical window, in chronological order.
  function plot(el, rows, bars=false) {
    if(!el.clientWidth) return;
    const values=rows.map(p=>p.value).filter(Number.isFinite);
    const score=!bars&&view.field==='score';
    el.onkeydown=el.onpointermove=el.onpointerleave=el.onpointerdown=el.onfocus=el.onblur=null;
    el.setAttribute('aria-label',bars?`BTC · ${view.period} недель · ${values.length} периодов`:
      `${fields[view.field][0]} · ${view.span} недель`);
    if(values.length<(bars?1:2)){el.innerHTML=empty;return;}
    const [lo,hi,step]=scale(values,score,bars);
    const width=el.clientWidth,height=el.clientHeight;
    const left=bars?54:47, right=width-10, top=16, base=height-34;
    const dx=(right-left)/(bars?rows.length:rows.length-1);
    const x=i=>left+dx*(i+(bars ? 0.5 : 0));
    const y=v=>base-(v-lo)/(hi-lo)*(base-top);
    const text=(x,y,s,anchor='middle')=>`<text x="${x}" y="${y}" text-anchor="${anchor}">${s}</text>`;
    let svg='';
    for(let i=0;i<=Math.round((hi-lo)/step);i++) {
      const v=lo+i*step, yy=y(v);
      svg+=`<line x1="${left}" y1="${yy}" x2="${right}" y2="${yy}" stroke="${Math.abs(v)<step*.001?'#c6cede':'#e9edf4'}"/>`+
        text(left-8,yy+4,num(Math.abs(v)<step*.001?0:v,4)+(bars?'%':''),'end');
    }
    const ticks=Math.min(rows.length,Math.max(2,Math.min(8,Math.floor((right-left)/90))));
    for(let i=0;i<ticks;i++){
      const index=Math.round(i*(rows.length-1)/Math.max(1,ticks-1));
      const label=tickDate(rows[index].date,bars?365:view.span*7);
      const pos=ticks===1?x(0):i===0?left:i===ticks-1?right:x(index);
      svg+=text(pos,height-7,label,ticks===1?'middle':i===0?'start':i===ticks-1?'end':'middle');
    }
    if(bars) {
      const size=Math.max(1,Math.min(46,dx*.66));
      rows.forEach((p,i)=>{
        if(p.value==null)return;
        const yy=y(p.value), h=Math.max(1,Math.abs(yy-y(0)));
        svg+=`<rect class="sample" x="${x(i)-size/2}" y="${Math.min(yy,y(0))}" width="${size}" height="${h}" rx="${Math.min(5,size/4,h/3)}" fill="${p.value>0?'#29b496':p.value<0?'#eb7687':'#9aa2b2'}"/>`;
      });
    } else {
      const line=path(rows,x,y);
      if(values.length===rows.length) {
        svg+=`<defs><linearGradient id="signal-fill" x2="0" y2="1"><stop stop-color="#6871df" stop-opacity=".23"/><stop offset="1" stop-color="#6871df" stop-opacity=".01"/></linearGradient></defs>
          <path d="${line}L${right} ${base}H${left}Z" fill="url(#signal-fill)"/>`;
      }
      svg+=`<path d="${line}" stroke="#626bdd" stroke-width="2.4" stroke-linejoin="round" fill="none"/>`;
      if(rows.at(-1).value!=null)svg+=`<circle cx="${right}" cy="${y(rows.at(-1).value)}" r="4.5" stroke="white" stroke-width="2" fill="#626bdd"/>`;
    }
    el.innerHTML=`<svg viewBox="0 0 ${width} ${height}">${svg}<line class="cross" x1="0" x2="0" y1="${top}" y2="${base}" visibility="hidden"/></svg><div class="tooltip" hidden></div>`;
    const tip=el.querySelector('.tooltip'), cross=el.querySelector('.cross');
    let index=rows.length-1;
    function inspect(i) {
      index=Math.max(0,Math.min(rows.length-1,i));
      const p=rows[index];
      tip.innerHTML=`<b>${date(p.date)}</b><br>`+(bars?`Доходность ${pct(p.return)}<br>Просадка ${pct(p.drawdown)}`:fmt(p.value,view.field));
      tip.hidden=false;
      const xx=x(index);
      tip.style.left=Math.max(0,Math.min(width-tip.offsetWidth,xx>width*.55?xx-tip.offsetWidth-9:xx+9))+'px';
      cross.setAttribute('transform',`translate(${xx} 0)`);
      cross.setAttribute('visibility','visible');
    }
    el.onpointermove=el.onpointerdown=e=>inspect(Math.round((e.clientX-el.getBoundingClientRect().left-x(0))/dx));
    el.onfocus=()=>inspect(index);
    el.onkeydown=e=>{
      if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();inspect(index+(e.key==='ArrowRight'?1:-1));}
      if(e.key==='Escape') el.blur();
    };
    el.onblur=el.onpointerleave=()=>{tip.hidden=true;cross.setAttribute('visibility','hidden');};
  }

  function liquidity(){
    const d=state.data, rows=(d.gli||[]).slice(-24), current=rows.at(-1)||{};
    $('#liquidity-metrics').innerHTML=metric('Индекс GLI',num(current.gli),date(current.date))+
      metric('Изменение GLI · 6 мес.',current.dg==null?'—':num(current.dg)+' σ','')+
      metric('Фаза',esc(current.phase||'—'),'')+metric('Bitcoin',money(d.summary.btc),date(d.summary.as_of));
    $('#components').innerHTML=Object.entries(labels).map(([key,name])=>{
      const series=rows.map(p=>({value:p[key]}));
      return `<div><small>${name}</small><b>${num(current[key])}</b>${mini(series,'#189887')}</div>`;
    }).join('');
  }

  function performance(){
    const rows=state.data.effectiveness||[];
    $('#effectiveness').innerHTML=table(['Индикатор','Сигнал','Балл','Медиана','Доля роста','Недель','Дата'], rows.map(x=>{
      const item=state.data.signals.find(s=>s.id===x.id);
      const sample=x[view.sample], positive=sample.positive_share;
      const tone=item.status==='Риск'?'negative':item.status==='Благоприятно'?'positive':'';
      return `<tr><td>${fields[x.id][0]}</td><td class="${tone}">${esc(item.status)}</td><td>${num(item.score)}</td><td>${signed(sample.median_return)}</td>
        <td><span class="share"><i style="--pct:${positive||0}%"></i>${share(positive)}</span></td><td>${num(sample.count)}</td><td>${date(item.as_of)}</td></tr>`;
    }));
  }

  function signals(){
    const d=state.data;
    const id=view.field;
    const item=d.signals.find(x=>x.id===id);
    const value=item?item.value:d.summary.score;
    $('#signal-asof').textContent=date(d.summary.as_of);
    $('#score-reset').textContent=item?'← Общая оценка':'Общая оценка';
    $('#score-reset').disabled=!item;
    $('#signal-value').innerHTML=`<strong>${fmt(value,id)}</strong>`+
      (item?`<span>${fields[id][0]}</span>`:`<span>из 100</span><em>${esc(d.summary.regime)}</em>`);
    $('#signals-table').innerHTML=table(['Индикатор','Динамика','Значение'],d.signals.map(row=>{
      const data=points(row.id);
      const color=row.status==='Риск'?'#dc6579':row.status==='Благоприятно'?'#14a383':'#898fa2';
      return `<tr data-field="${row.id}" class="${row.id===id?'chosen':''}"><td><button type="button" aria-pressed="${row.id===id}">${fields[row.id][0]}</button></td>
        <td>${mini(data,color)}</td><td>${fmt(row.value,row.id)}<span class="row-arrow" aria-hidden="true">›</span></td></tr>`;
    }));
    performance();
    plot($('#signal-plot'),points(id));
  }

  function analogs(){
    const selected=windows().find(row=>row.weeks===view.period)||{};
    const data=observations(view.period);
    $('#window-metrics').innerHTML=metric('Периодов',num(selected.count),'')+
      metric('Медиана',signed(selected.median_return),'')+metric('Доля роста',share(selected.positive_share),'')+
      metric('Макс. просадка',signed(selected.worst_drawdown),'');
    $('#window-method').textContent=state.analogsMode==='score'?'Оценка ±10 баллов':'DXY · GLI · ставка 2Y';
    $('#analogs-table').innerHTML=table(['Горизонт','Периодов','Медиана','Доля роста','Мин. доходность','Макс. доходность','Макс. просадка'],
      windows().map(row=>{
        const values=observations(row.weeks).map(p=>p.return);
        return `<tr class="${view.period===row.weeks?'chosen':''}"><td>${row.weeks} нед.</td><td>${row.count}</td><td>${signed(row.median_return)}</td>
          <td>${share(row.positive_share)}</td><td>${values.length?signed(Math.min(...values)):'—'}</td>
          <td>${values.length?signed(Math.max(...values)):'—'}</td><td>${signed(row.worst_drawdown)}</td></tr>`;
      }));
    plot($('#window-plot'),data.map(row=>({...row,value:row[view.outcome]})),true);
  }

  function render(){
    if(!state.data)return;
    liquidity();signals();analogs();
    for(const t of document.querySelectorAll('.data-table')) {
      const headers = [...t.querySelectorAll('th')].map(th=>th.textContent);
      t.querySelectorAll('td').forEach(td=>td.dataset.label=headers[td.cellIndex]);
    }
  }

  $('#signals-table').addEventListener('click',e=>{
    const row=e.target.closest('tr[data-field]');
    if(!row)return;
    view.field=view.field===row.dataset.field?'score':row.dataset.field;
    render();
    const button=$('#signals-table [data-field="'+row.dataset.field+'"] button');
    if(e.detail===0)button.focus({preventScroll:true});
    else if(window.innerWidth<=900) $('.signal-chart').scrollIntoView({block:'start'});
  });
  $('#score-reset').onclick=()=>{view.field='score';render();};

  for(const key of ['span','period','sample','outcome','mode']) {
    document.querySelectorAll('.research button[data-'+key+']').forEach(button=>{
      button.onclick=()=>{
        const value=button.dataset[key];
        if(key==='mode')state.analogsMode=value;
        else view[key]=['span','period'].includes(key)?Number(value):value;
        for(const b of button.parentElement.children){
          b.classList.toggle('active',b===button);
          b.setAttribute('aria-pressed',String(b===button));
        }
        render();
      };
    });
  }

  function redraw(){
    if(!state.data)return;
    const field=view.field;
    if($('#signals').offsetWidth)plot($('#signal-plot'),points(field));
    if($('#analogs').offsetWidth)plot($('#window-plot'),observations(view.period).map(row=>({...row,value:row[view.outcome]})),true);
  }
  function question(page){
    if(!state.data) return '';
    if(page==='liquidity'){
      const period=state.ranges.liquidity;
      const frame=period==='all'?'вся история':period+' дней';
      return `Объясни связь GLI и BTC. На графике ${frame}, сдвиг GLI ${state.shift} нед. ${$('#correlation').innerText.replace(/\s+/g,' ')}.`;
    }
    if(page==='signals'){
      const valid=points(view.field).filter(p=>p.value!=null);
      const change=valid.length?`от ${fmt(valid[0].value,view.field)} до ${fmt(valid.at(-1).value,view.field)}`:'мало данных';
      return `Разбери сигналы BTC и показатель «${fields[view.field][0]}» за ${view.span} нед. (${change}). Что повлияло на оценку и риск?`;
    }
    const metricName=view.outcome==='return'?'доходность':'просадку';
    const method=state.analogsMode==='score'?'по баллу ±10':'по факторам DXY, GLI и ставке 2Y';
    return `Разбери ${metricName} BTC за ${view.period} нед. в похожих периодах ${method}. Насколько надёжна выборка?`;
  }
  return {render,redraw,question};
}

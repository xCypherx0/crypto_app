// The Bitcoin model retains its own weekly series. The price chart uses the selected USD market.
const markets = (() => {
  const names = {BTC:'Bitcoin',ETH:'Ethereum',SOL:'Solana',XRP:'XRP',DOGE:'Dogecoin',ADA:'Cardano',LTC:'Litecoin',LINK:'Chainlink'};
  const colors = {BTC:'#ec832c',ETH:'#6675d9',SOL:'#8356ce',XRP:'#45576e',DOGE:'#b08b18',ADA:'#326aca',LTC:'#4876bf',LINK:'#375ac8'};
  const $ = s => document.querySelector(s);
  const history = new Map(), quotes = new Map(), loading = new Set();
  const pickerRows = new Map();
  const icon = symbol => '/static/assets/'+symbol.toLowerCase()+'.svg';
  const dollars = n => {
    if (n == null) return '—';
    const digits=n>=10000?0:n>=1?2:n>=.1?4:5;
    return '$'+Number(n).toLocaleString('ru-RU',{minimumFractionDigits:digits,maximumFractionDigits:digits});
  };
  const time = at => new Date(at).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
  const date = at => new Date(at).toLocaleDateString('ru-RU',{day:'numeric',month:'short'});
  const percent = delta => delta==null?'—':delta.toLocaleString('ru-RU',{maximumFractionDigits:2,signDisplay:'exceptZero'})+'%';
  let symbol='BTC', onChange, stream={};

  function updatePickerQuote(key) {
    const row=pickerRows.get(key);
    if(!row) return;
    const quote=quotes.get(key);
    const liveBitcoin=key==='BTC'&&stream.live;
    const delta=quote?.change24h;
    row.querySelector('.asset-option-price').textContent=dollars(liveBitcoin?stream.price:quote?.price);
    const change=row.querySelector('.asset-option-change');
    change.textContent=percent(delta);
    change.classList.toggle('negative',delta<0);
    change.classList.toggle('positive',delta>0);
    row.classList.toggle('stale',!liveBitcoin&&quote?.price!=null&&!quote.live);
  }

  function setupPicker() {
    const heading=$('.instrument');
    const trigger=document.createElement('button');
    trigger.type='button';
    trigger.id='asset-picker-trigger';
    trigger.setAttribute('popovertarget','asset-picker');
    trigger.setAttribute('aria-haspopup','dialog');
    trigger.setAttribute('aria-controls','asset-picker');
    trigger.setAttribute('aria-expanded','false');
    const chevron=heading.querySelector('svg');
    chevron.classList.add('asset-picker-chevron');
    trigger.append($('#asset-icon'),$('#asset-name'),$('#asset-pair'),chevron);
    heading.replaceChildren(trigger);

    const picker=document.createElement('div');
    picker.id='asset-picker';
    picker.setAttribute('popover','auto');
    picker.setAttribute('role','dialog');
    picker.setAttribute('aria-labelledby','asset-picker-title');
    picker.innerHTML=`
      <div class="asset-picker-heading">
        <h2 id="asset-picker-title">Выбор криптовалюты</h2>
        <button id="asset-picker-close" type="button" aria-label="Закрыть выбор криптовалюты" popovertarget="asset-picker" popovertargetaction="hide">
          <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
        </button>
      </div>
      <div class="asset-search-field">
        <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 4 4"/></svg>
        <input id="asset-search" type="text" role="combobox" aria-label="Поиск по названию или тикеру"
          aria-autocomplete="list" aria-controls="asset-options" aria-expanded="false"
          placeholder="Название или тикер" autocomplete="off" spellcheck="false" autofocus>
      </div>
      <div class="asset-picker-columns" aria-hidden="true"><span>Монета</span><span>Цена</span><span>За 24 ч</span></div>
      <div id="asset-options" role="listbox" aria-label="Криптовалюты"></div>
      <div id="asset-picker-empty" role="status" hidden>Монеты не найдены</div>`;
    heading.after(picker);

    const search=$('#asset-search');
    const close=$('#asset-picker-close');
    const list=$('#asset-options');
    const empty=$('#asset-picker-empty');
    const phone=window.matchMedia('(max-width: 600px)');
    const rows=[];
    let active=null;
    for (const [key,name] of Object.entries(names)) {
      const row=document.createElement('div');
      row.id='asset-option-'+key;
      row.className='asset-option';
      row.dataset.symbol=key;
      row.setAttribute('role','option');
      row.setAttribute('aria-selected','false');
      row.innerHTML=`
        <span class="asset-option-label"><img width="30" height="30" alt="" src="${icon(key)}">
          <span><strong>${name}</strong><small>${key}</small></span></span>
        <span class="asset-option-price">—</span>
        <span class="asset-option-change">—</span>
        <svg class="asset-option-check ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>`;
      row.addEventListener('click',()=>selectAsset(row));
      rows.push(row);
      pickerRows.set(key,row);
      list.append(row);
    }

    function selectAsset(row) {
      choose(row.dataset.symbol);
      picker.hidePopover();
      trigger.focus({preventScroll:true});
    }

    function setActive(row) {
      active?.classList.remove('is-active');
      active=row;
      if(!row) {
        search.removeAttribute('aria-activedescendant');
        return;
      }
      row.classList.add('is-active');
      search.setAttribute('aria-activedescendant',row.id);
      const rowRect=row.getBoundingClientRect();
      const listRect=list.getBoundingClientRect();
      if(rowRect.bottom>listRect.bottom) list.scrollTop+=rowRect.bottom-listRect.bottom;
      if(rowRect.top<listRect.top) list.scrollTop-=listRect.top-rowRect.top;
    }

    function filterRows(preferSelection=false) {
      const query=search.value.trim().toLowerCase();
      for (const row of rows) {
        const key=row.dataset.symbol;
        row.hidden=!(key.toLowerCase().includes(query)||names[key].toLowerCase().includes(query));
      }
      const first=rows.find(row=>!row.hidden);
      empty.hidden=Boolean(first);
      list.hidden=!first;
      search.setAttribute('aria-expanded',String(Boolean(first)));
      setActive(preferSelection?pickerRows.get(symbol):first);
    }

    function positionPicker() {
      const anchor=trigger.getBoundingClientRect();
      const view=document.documentElement;
      const below=view.clientHeight-anchor.bottom-22;
      const above=anchor.top-22;
      const placeAbove=below<305&&above>below;
      picker.style.setProperty('--picker-left',Math.max(14,Math.min(anchor.left,view.clientWidth-434))+'px');
      picker.style.setProperty('--picker-space',Math.max(130,placeAbove?above:below)+'px');
      picker.style.setProperty('--picker-top',placeAbove?'auto':anchor.bottom+8+'px');
      picker.style.setProperty('--picker-bottom',placeAbove?view.clientHeight-anchor.top+8+'px':'auto');
      const viewport=window.visualViewport;
      if(phone.matches&&viewport) {
        picker.style.setProperty('--picker-screen',viewport.height+'px');
        picker.style.setProperty('--picker-keyboard',Math.max(0,view.clientHeight-viewport.height-viewport.offsetTop)+'px');
      }
    }

    picker.addEventListener('beforetoggle',event=>{
      const open=event.newState==='open';
      trigger.setAttribute('aria-expanded',String(open));
      if(open) {
        search.autofocus=!phone.matches;
        close.autofocus=phone.matches;
        search.value='';
        positionPicker();
        filterRows(true);
      } else {
        search.setAttribute('aria-expanded','false');
        setActive(null);
      }
    });
    picker.addEventListener('toggle',event=>{
      if(event.newState==='open') setActive(pickerRows.get(symbol));
    });
    search.addEventListener('input',()=>filterRows());
    search.addEventListener('keydown',event=>{
      if(event.isComposing) return;
      if(event.key==='Enter'&&active) {
        event.preventDefault();
        selectAsset(active);
      }
      if(event.key!=='ArrowDown'&&event.key!=='ArrowUp') return;
      event.preventDefault();
      const visible=rows.filter(row=>!row.hidden);
      const next=visible.indexOf(active)+(event.key==='ArrowDown'?1:-1);
      setActive(visible[Math.max(0,Math.min(next,visible.length-1))]);
    });

    document.addEventListener('focusin',event=>{
      if(picker.matches(':popover-open')&&!picker.contains(event.target)&&event.target!==trigger) picker.hidePopover();
    });
    const reposition=()=>{
      if(picker.matches(':popover-open')) positionPicker();
    };
    for(const event of ['scroll','resize']) {
      window.addEventListener(event,reposition,{passive:true});
      window.visualViewport?.addEventListener(event,reposition,{passive:true});
    }
    window.addEventListener('hashchange',()=>{
      if(picker.matches(':popover-open')) picker.hidePopover();
    });
  }

  function syncBitcoin(tick) {
    stream=tick;
    updatePickerQuote('BTC');
    const button=$('.coin[data-symbol="BTC"]');
    if(!button) return;
    const fallback=quotes.get('BTC');
    button.querySelector('.coin-price').textContent=dollars(tick.live?tick.price:fallback?.price);
    if(tick.live) button.title='Цена Coinbase · '+time(tick.at)+' · за сутки по CoinGecko';
  }
  function refreshSelection() {
    $('#asset-icon').src=icon(symbol);
    $('#asset-name').textContent=names[symbol];
    $('#asset-pair').textContent=symbol+' / USD';
    $('#asset-picker-trigger').setAttribute('aria-label','Выбрать криптовалюту. Текущая монета '+names[symbol]+', '+symbol);
    for(const [key,row] of pickerRows) row.setAttribute('aria-selected',String(key===symbol));
    $('#overview-chart').setAttribute('aria-label','График цены '+names[symbol]+' в долларах');
    $('#chat-scope').textContent=symbol==='BTC'?'Спросите о цене Bitcoin или попросите объяснить любой сигнал.':'Выбрана монета '+names[symbol]+'. Можно спросить о её цене или об условиях для Bitcoin.';
    document.querySelectorAll('.coin').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.symbol===symbol)));
    document.documentElement.style.setProperty('--coin',colors[symbol]);
    document.dispatchEvent(new Event('assetchange'));
  }

  async function loadHistory(key) {
    if(key==='BTC'||loading.has(key)) return;
    loading.add(key);
    if(key===symbol) onChange();
    try {
      const response=await fetch('/api/markets/'+key);
      if(!response.ok) throw Error();
      const data=await response.json();
      if(data.daily.length) history.set(key,{
        rows:data.daily.map(row=>({date:row.date,btc:row.price})),
        stale:data.stale, fetched:Date.now()
      });
    } catch {
      const saved=history.get(key);
      if(saved) saved.stale=true;
    } finally {
      loading.delete(key);
      if(symbol===key) onChange();
    }
  }

  function choose(key) {
    if(!Object.hasOwn(names,key)) return;
    symbol=key;
    refreshSelection();
    if(key!=='BTC'&&(!history.has(key)||Date.now()-history.get(key).fetched>3600000)) loadHistory(key);
    else onChange();
  }

  async function refresh() {
    try {
      const response=await fetch('/api/markets');
      if(!response.ok) throw Error();
      const rows=await response.json();
      for (const row of rows) {
        const button=$('.coin[data-symbol="'+row.symbol+'"]');
        if(!button) continue;
        quotes.set(row.symbol,row);
        const pct=button.querySelector('.coin-change');
        const delta=row.change24h;
        button.querySelector('.coin-price').textContent=dollars(row.price);
        pct.className='coin-change '+(delta==null?'':delta<0?'negative':'positive');
        pct.textContent=percent(delta);
        button.title=row.at?'CoinGecko · '+date(row.at)+' '+time(row.at):'Нет котировки';
        button.classList.toggle('stale',!row.live);
        updatePickerQuote(row.symbol);
      }
      syncBitcoin(stream);
      const times=rows.map(r=>r.at).filter(Boolean).sort();
      $('#coins-note').textContent=rows.every(r=>r.live) && times.length
        ? 'Изменение за сутки · CoinGecko · '+time(times.at(-1))
        : 'CoinGecko · часть котировок сохранена ранее';
    } catch {
      quotes.forEach(q=>q.live=false);
      document.querySelectorAll(".coin").forEach(button=>button.classList.add("stale"));
      for(const key of pickerRows.keys()) updatePickerQuote(key);
      $('#coins-note').textContent='Котировки временно не обновляются';
    }
    const cached=history.get(symbol);
    if(symbol!=='BTC' && (!cached||Date.now()-cached.fetched>3600000)) loadHistory(symbol);
    onChange();
  }

  function setup(callback) {
    onChange=callback;
    setupPicker();
    for(const [key,name] of Object.entries(names)) {
      const button=document.createElement('button');
      button.type='button';
      button.className='coin';
      button.dataset.symbol=key;
      button.innerHTML=`<span class="coin-label"><img width="31" height="31" alt="" src="${icon(key)}"><span>${name}<small>${key}</small></span></span><span class="coin-price">—</span><span class="coin-change">—</span>`;
      button.addEventListener('click',()=>{
        choose(key);
        if(window.innerWidth<=1020) $('.primary').scrollIntoView({block:'start'});
      });
      $('#coins').append(button);
    }
    refreshSelection();
    refresh();
    setInterval(refresh,60000);
    $('[data-guide]').addEventListener('click',()=>$('#guide').showModal());
    $('#guide').addEventListener('click',e=>{
      if(e.target!==e.currentTarget)return;
      const r=e.target.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) e.target.close();
    });
  }

  function series(data) {return symbol==='BTC' ? data?.daily||[] : history.get(symbol)?.rows||[];}
  function quote(btc) {return symbol==='BTC'&&btc?.live ? btc : quotes.get(symbol)||{};}
  function status(data,btc) {
    const rows=series(data), last=rows.at(-1), q=quote(btc);
    const saved=history.get(symbol);
    $('#quote-time').textContent=q.live?'На '+time(q.at):last?'Закрытие · '+date(last.date):'';
    const label=$('#price-note');
    label.textContent=saved?.stale?'Сохранённая история на '+date(last.date)+'. Более свежих закрытий пока нет.':'';
    label.hidden=!label.textContent;
    $('#overview .chart-empty').textContent=loading.has(symbol)?'Загружаем историю '+symbol+'…':'Недостаточно данных для графика';
  }
  return {setup,series,quote,status,refresh,dollars,syncBitcoin,get symbol(){return symbol;},get color(){return colors[symbol];}};
})();

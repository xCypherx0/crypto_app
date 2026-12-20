// The Bitcoin model retains its own weekly series. The price chart uses the selected USD market.
const markets = (() => {
  const names = {BTC:'Bitcoin',ETH:'Ethereum',SOL:'Solana',XRP:'XRP',DOGE:'Dogecoin',ADA:'Cardano',LTC:'Litecoin',LINK:'Chainlink'};
  const colors = {BTC:'#ec832c',ETH:'#6675d9',SOL:'#8356ce',XRP:'#45576e',DOGE:'#b08b18',ADA:'#326aca',LTC:'#4876bf',LINK:'#375ac8'};
  const $ = s => document.querySelector(s);
  const select = $('#asset-select');
  const history = new Map(), quotes = new Map(), loading = new Set();
  const icon = symbol => '/static/assets/'+symbol.toLowerCase()+'.svg';
  const dollars = n => {
    if (n == null) return '—';
    const digits=n>=10000?0:n>=1?2:n>=.1?4:5;
    return '$'+Number(n).toLocaleString('ru-RU',{minimumFractionDigits:digits,maximumFractionDigits:digits});
  };
  const time = at => new Date(at).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
  const date = at => new Date(at).toLocaleDateString('ru-RU',{day:'numeric',month:'short'});
  let symbol='BTC', onChange, stream={};
  function syncBitcoin(tick) {
    stream=tick;
    const button=$('.coin[data-symbol="BTC"]');
    if(!button) return;
    const fallback=quotes.get('BTC');
    button.querySelector('.coin-price').textContent=dollars(tick.live?tick.price:fallback?.price);
    if(tick.live) button.title='Цена Coinbase · '+time(tick.at)+' · за сутки по CoinGecko';
  }
  function refreshSelection() {
    select.value=symbol;
    $('#asset-icon').src=icon(symbol);
    $('#asset-name').textContent=names[symbol];
    $('#asset-pair').textContent=symbol+' / USD';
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
        pct.textContent=delta==null?'—':delta.toLocaleString('ru-RU',{maximumFractionDigits:2,signDisplay:'exceptZero'})+'%';
        button.title=row.at?'CoinGecko · '+date(row.at)+' '+time(row.at):'Нет котировки';
        button.classList.toggle('stale',!row.live);
      }
      syncBitcoin(stream);
      const times=rows.map(r=>r.at).filter(Boolean).sort();
      $('#coins-note').textContent=rows.every(r=>r.live) && times.length
        ? 'Изменение за сутки · CoinGecko · '+time(times.at(-1))
        : 'CoinGecko · часть котировок сохранена ранее';
    } catch {
      quotes.forEach(q=>q.live=false);
      document.querySelectorAll(".coin").forEach(button=>button.classList.add("stale"));
      $('#coins-note').textContent='Котировки временно не обновляются';
    }
    const cached=history.get(symbol);
    if(symbol!=='BTC' && (!cached||Date.now()-cached.fetched>3600000)) loadHistory(symbol);
    onChange();
  }

  function setup(callback) {
    onChange=callback;
    for(const [key,name] of Object.entries(names)) {
      select.add(new Option(name+' · '+key,key));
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
    select.addEventListener('change',()=>choose(select.value));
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

(() => {
  'use strict';

  const card = document.querySelector('#analyst .chat-card');
  const chat = document.querySelector('#chat');
  const question = document.querySelector('#question');
  const form = document.querySelector('#chat-form');
  if (!card || !chat || !question || !form) return;

  const prompts = {
    overview: ['Что движет рынком сейчас?', 'Какие факторы сейчас определяют режим рынка Bitcoin?'],
    liquidity: ['Что показывает GLI?', 'Как изменился индекс GLI за последние недели и какие компоненты повлияли на него?'],
    signals: ['Какие сигналы выделяются?', 'Какие макросигналы сейчас сильнее всего влияют на общую оценку и почему?'],
    analogs: ['Чем похожи эти периоды?', 'Какие исторические периоды больше всего похожи на текущий и в чём различия?'],
  };

  const home = document.createComment('Позиция карточки диалога в разделе AI-аналитика');
  card.before(home);
  card.id ||= 'analyst-chat';
  card.tabIndex = -1;

  const widget = document.createElement('div');
  widget.className = 'assistant-corner';
  widget.innerHTML = `
    <button class="assistant-launcher" type="button" aria-label="Спросить AI">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 11.5v3a2 2 0 0 1-2 2h-5.8l-4.7 3v-3H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h10M8 11h7"/><circle cx="19" cy="6.5" r="2.3"/></svg>
      <span>Спросить AI</span>
    </button>
    <section class="assistant-panel" id="assistant-panel" role="dialog" aria-labelledby="assistant-title" tabindex="-1" hidden>
      <header class="assistant-header">
        <h2 id="assistant-title">AI-аналитик</h2>
        <div class="assistant-window-actions">
          <a class="assistant-icon-button" href="#analyst" aria-label="Открыть раздел AI-аналитика" title="Открыть раздел AI-аналитика">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5h5v5M19 5l-7 7M10 19H5v-5M5 19l7-7"/></svg>
          </a>
          <button class="assistant-icon-button assistant-close" type="button" aria-label="Закрыть окно" title="Закрыть (Esc)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
          </button>
        </div>
      </header>
    </section>`;
  document.body.append(widget);

  const launcher = widget.querySelector('.assistant-launcher');
  const panel = widget.querySelector('.assistant-panel');
  const expand = panel.querySelector('a');
  const close = panel.querySelector('.assistant-close');
  const prompt = document.createElement('button');
  prompt.className = 'assistant-prompt';
  prompt.type = 'button';
  const touch = window.matchMedia('(pointer: coarse)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const viewport = window.visualViewport;
  const isAnalyst = () => window.location.hash === '#analyst';

  let expandRequested = false;

  function updatePrompt() {
    const section = window.location.hash.slice(1);
    const coin = ['signals','analogs','liquidity'].includes(section)?'BTC':markets.symbol;
    const [label, suggestion] = (section==='' || section==='overview') && coin!=='BTC'
      ? [`Как изменилась цена ${coin}?`, `Как изменилась цена ${coin} за последние сутки?`]
      : Object.hasOwn(prompts, section) ? prompts[section] : prompts.overview;
    panel.querySelector('#assistant-title').textContent='Аналитик · '+coin;
    prompt.textContent = label;
    prompt.dataset.question = suggestion;
    prompt.setAttribute('aria-label', `Подставить вопрос: ${suggestion}`);
  }

  function updateLauncher() {
    launcher.title = isAnalyst() ? 'Перейти к вопросу' : 'Открыть аналитика';
    if (isAnalyst()) {
      launcher.setAttribute('aria-controls', card.id);
      launcher.removeAttribute('aria-haspopup');
      launcher.removeAttribute('aria-expanded');
    } else {
      launcher.setAttribute('aria-controls', panel.id);
      launcher.setAttribute('aria-haspopup', 'dialog');
      launcher.setAttribute('aria-expanded', String(!panel.hidden));
    }
  }

  function placeAboveKeyboard() {
    if (!viewport || panel.hidden) return;
    const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    widget.style.setProperty('--assistant-keyboard', `${inset}px`);
    if (inset > 0 && document.activeElement === question) {
      const clipped = form.getBoundingClientRect().bottom - card.getBoundingClientRect().bottom;
      if (clipped > 0) card.scrollTop += clipped + 4;
    }
  }

  function show() {
    const status = document.querySelector('#source-alert');
    if (status?.matches(':popover-open')) status.hidePopover();
    panel.hidden = false;
    launcher.hidden = true;
    panel.append(card);
    form.before(prompt);
    updateLauncher();
    updatePrompt();
    placeAboveKeyboard();
    chat.scrollTop = chat.scrollHeight;
    (touch.matches || question.disabled ? panel : question).focus({preventScroll: true});
  }

  function hide(returnFocus = true) {
    prompt.remove();
    home.after(card);
    panel.hidden = true;
    launcher.hidden = false;
    widget.style.removeProperty('--assistant-keyboard');
    updateLauncher();
    if (returnFocus) launcher.focus({preventScroll: true});
  }

  function focusFullChat(focusInput = true) {
    card.scrollIntoView({block: 'nearest'});
    if (focusInput && !question.disabled) {
      question.focus({preventScroll: true});
      question.scrollIntoView({block: 'nearest'});
    } else {
      card.focus({preventScroll: true});
    }
    if (!reducedMotion.matches) {
      card.animate([
        {outline: '2px solid #e85c19', outlineOffset: '2px'},
        {outline: '2px solid transparent', outlineOffset: '4px'},
      ], {duration: 900, easing: 'ease-out'});
    }
  }

  let suggested='';
  question.addEventListener('input',()=>{suggested='';});
  document.addEventListener('explain',event=>{
    if(panel.hidden) show();
    if((!question.value.trim()||question.value===suggested) && !question.disabled && event.detail){
      suggested=event.detail.question;
      question.value=suggested;
      question.dataset.scope=event.detail.symbol;
      question.setSelectionRange(0,0);
    }
    if(!question.disabled)question.focus({preventScroll:true});
  });
  launcher.addEventListener('click', () => {
    if (isAnalyst()) focusFullChat();
    else show();
  });
  close.addEventListener('click', () => hide());
  expand.addEventListener('click', (event) => {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      expandRequested = true;
    }
  });
  prompt.addEventListener('click', () => {
    if (question.disabled || question.value) return;
    if(['#liquidity','#signals','#analogs'].includes(location.hash))question.dataset.scope='BTC';
    question.value = prompt.dataset.question;
    question.focus({preventScroll: true});
  });

  document.addEventListener('assetchange',updatePrompt);
  window.addEventListener('hashchange', () => {
    if (isAnalyst() && !panel.hidden) {
      const moveFocus = expandRequested || panel.contains(document.activeElement);
      hide(false);
      if (moveFocus) focusFullChat(!touch.matches);
    }
    expandRequested = false;
    updateLauncher();
    updatePrompt();
  });
  document.addEventListener('keydown', (event) => {
    if (!panel.hidden && event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) {
      event.preventDefault();
      hide();
    }
  });
  viewport?.addEventListener('resize', placeAboveKeyboard);
  viewport?.addEventListener('scroll', placeAboveKeyboard);
  updateLauncher();
})();

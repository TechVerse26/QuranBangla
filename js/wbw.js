// ---------- শব্দে শব্দে কুরআন শিক্ষা (Word-by-Word) ----------
// ডেটা: data/wbw/<সূরা>.json (scripts/build-wbw-data.py)। এখানে কোনো অর্থ/ব্যাকরণ অনুমান করা হয় না;
// যা নেই তা দেখানো হয় না, আর আয়াতের শব্দ হুবহু না মিললে পুরো আয়াতেই "মেলেনি" জানানো হয়।
// বিদ্যমান .qw span-এর টেক্সট বদলানো হয় না (অর্থ বসে CSS ::after দিয়ে), তাই তাজবীদ রং ও
// অডিও শব্দ-হাইলাইট আগের মতোই থাকে। ওয়েব ও অ্যাপ — দুই রিডারেই কাজ করে।
(function(root){
  'use strict';
  const BISMILLAH = ['بسم','الله','الرحمن','الرحيم'];

  // তুলনার জন্য শুধু মূল হরফ রাখা হয় (হরকত, ওয়াকফ চিহ্ন, তাতওয়ীল বাদ)
  function skel(s){
    return String(s || '').normalize('NFD')
      .replace(/[^\u0621-\u063A\u0641-\u064A\u0671-\u06D3]/g, '')
      .replace(/\u0671/g, '\u0627').replace(/[\u0649\u06CC]/g, '\u064A')
      .replace(/\u06A9/g, '\u0643').replace(/\u0621/g, '');
  }

  // tokens (স্ক্রিনের শব্দ) ↔ words (ডেটা)। ফল: প্রতিটি token-এর word index-এর তালিকা, বা null।
  function align(tokens, words){
    const t = tokens.map(skel), w = words.map(x => skel(x[0]));
    const map = tokens.map(() => []);
    // কিছু উসমানী সংস্করণে দীর্ঘ-আ এর বাহক ইয়া থাকে/থাকে না (يَٰصَىٰحِبَيِ) — ক্রম অটুট থাকায় এটুকু ছাড় নিরাপদ
    const eq = (a, b) => a === b || (a.length > 3 && a.replace(/\u064A/g, '') === b.replace(/\u064A/g, ''));
    const next = k => { while(k < t.length && !t[k]) k++; return k; };
    let i = next(0), j = 0;
    for(; i < t.length && j < w.length; i = next(i + 1), j++){
      if(eq(t[i], w[j])){ map[i].push(j); continue; }
      const k = next(i + 1);
      if(k < t.length && t[i] + t[k] === w[j]){ map[i].push(j); map[k].push(j); i = k; continue; }
      if(t[i] === w[j] + w[j + 1]){ map[i].push(j, j + 1); j++; continue; }
      return null;
    }
    return (i >= t.length && j === w.length) ? map : null;
  }

  function hasBismillahPrefix(surah, ayah, tokens){
    return ayah === 1 && surah !== 1 && surah !== 9 && tokens.length > 4 &&
      BISMILLAH.every((b, i) => skel(tokens[i]) === skel(b));
  }

  // ---------- Quranic Arabic Corpus ট্যাগ ----------
  const POS = { N:['বিশেষ্য (ইসম)','Noun'], V:['ক্রিয়া (ফে‘ল)','Verb'], P:['অব্যয় (হরফ)','Particle'] };
  const F = {
    PN:['নামবাচক','Proper noun'], PRON:['সর্বনাম','Pronoun'], DEM:['ইশারাবাচক','Demonstrative'], REL:['সম্বন্ধবাচক','Relative'],
    ADJ:['গুণবাচক (সিফাত)','Adjective'], T:['সময়বাচক','Time adverb'], LOC:['স্থানবাচক','Location adverb'],
    ACT_PCPL:['ইসমে ফায়েল','Active participle'], PASS_PCPL:['ইসমে মাফউল','Passive participle'], VN:['মাসদার','Verbal noun'], NV:['ক্রিয়াবাচক বিশেষ্য','Verbal-noun form'],
    INL:['হুরূফে মুকাত্তা‘আত','Quranic initials'], COND:['শর্তবাচক','Conditional'], INTG:['প্রশ্নবাচক','Interrogative'],
    PREF:['উপসর্গ','Prefix'], SUFF:['প্রত্যয়','Suffix'], DET:['নির্দিষ্টকারক “আল”','Determiner'], CONJ:['সংযোজক','Conjunction'], NEG:['না-বোধক','Negative'],
    AMD:['সংশোধনী','Amendment'], ANS:['উত্তরবাচক','Answer'], AVR:['প্রত্যাখ্যানসূচক','Aversion'], CAUS:['কারণবাচক','Cause'], CERT:['নিশ্চয়তাবাচক','Certainty'],
    CIRC:['অবস্থাবাচক (হাল)','Circumstantial'], COM:['সহার্থক','Comitative'], EQ:['সমতাবাচক','Equalisation'], EXH:['উৎসাহসূচক','Exhortation'],
    EXL:['ব্যাখ্যাসূচক','Explanation'], EXP:['ব্যতিক্রমসূচক','Exceptive'], FUT:['ভবিষ্যৎসূচক','Future'], INC:['সূচনাবাচক','Inceptive'], INT:['তাফসিরি','Interpretation'],
    PRO:['নিষেধবাচক','Prohibition'], PREV:['প্রতিবন্ধক','Preventive'], REM:['পুনরারম্ভসূচক','Resumption'], RES:['সীমাবদ্ধকারী','Restriction'],
    RET:['প্রত্যাহারবাচক','Retraction'], RSLT:['ফলবাচক','Result'], SUB:['অধীনতাসূচক','Subordinating'], SUP:['অতিরিক্ত','Supplemental'],
    SUR:['আকস্মিকতাসূচক','Surprise'], VOC:['সম্বোধনসূচক','Vocative'], EMPH:['জোরবাচক','Emphatic'], IMPV:['আদেশসূচক','Imperative'],
    PRP:['উদ্দেশ্যবাচক','Purpose'], ADDR:['সম্বোধন','Address'], ATT:['মনোযোগ আকর্ষণ','Attention'], DIST:['দূরত্বসূচক','Distance'],
    PERF:['অতীত কাল (মাযী)','Perfect'], IMPF:['বর্তমান/ভবিষ্যৎ (মুদারে)','Imperfect'], PASS:['কর্মবাচ্য','Passive voice'],
    'MOOD:IND':['মারফূ‘','Indicative mood'], 'MOOD:SUBJ':['মানসূব','Subjunctive mood'], 'MOOD:JUS':['মাজযূম','Jussive mood'],
    'FAM:إِنّ':['ইন্না-গোত্রীয়','Inna family'], 'FAM:كَان':['কানা-গোত্রীয়','Kana family'], 'FAM:كَاد':['কাদা-গোত্রীয়','Kada family'],
    NOM:['রফা‘ অবস্থা','Nominative'], ACC:['নসব অবস্থা','Accusative'], GEN:['জার অবস্থা','Genitive'], INDEF:['অনির্দিষ্ট','Indefinite']
  };
  const PERSON = { 1:['উত্তম পুরুষ','1st person'], 2:['মধ্যম পুরুষ','2nd person'], 3:['নাম পুরুষ','3rd person'] };
  const GENDER = { M:['পুংলিঙ্গ','Masculine'], F:['স্ত্রীলিঙ্গ','Feminine'] };
  const NUMBER = { S:['একবচন','Singular'], D:['দ্বিবচন','Dual'], P:['বহুবচন','Plural'] };
  const ROMAN = ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];

  // "form TAG FEAT|FEAT" → { form, text, root, lemma }
  function describe(segment, L){
    const [form, tag, feats] = segment.split(' ');
    const out = [(POS[tag] || [tag, tag])[L]];
    let root = '', lemma = '';
    feats.split('|').forEach(f => {
      const pgn = /^([123])?([MF])?([SDP])?$/.exec(f);
      if(f.startsWith('ROOT:')) root = f.slice(5);
      else if(f.startsWith('LEM:')) lemma = f.slice(4);
      else if(f === 'P' && tag === 'P') out.push(['হরফে জার','Preposition'][L]);
      else if(f === 'ACC' && tag === 'P') out.push(['নসবদানকারী','Accusative particle'][L]);
      else if(f.startsWith('VF:')) out.push(['ফর্ম ','Form '][L] + (ROMAN[f.slice(3) - 1] || f.slice(3)));
      else if(F[f]) out.push(F[f][L]);
      else if(pgn){
        if(pgn[1]) out.push(PERSON[pgn[1]][L]);
        if(pgn[2]) out.push(GENDER[pgn[2]][L]);
        if(pgn[3]) out.push(NUMBER[pgn[3]][L]);
      } else out.push(f);
    });
    return { form, text: out.join(', '), root, lemma };
  }

  if(typeof module !== 'undefined' && module.exports){ module.exports = { skel, align, describe, hasBismillahPrefix }; return; }

  // ---------- ডেটা: মেমোরি → IndexedDB → নেটওয়ার্ক (সূরা প্রতি, দরকার হলে) ----------
  const DB_NAME = 'quranBanglaWBW', STORE = 'surah', DATA_V = 1;
  const memory = new Map();
  let dbPromise = null;
  function db(){
    if(!dbPromise) dbPromise = new Promise(resolve => {
      try{
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      }catch(e){ resolve(null); }
    });
    return dbPromise;
  }
  async function idb(mode, fn){
    const d = await db();
    if(!d) return null;
    return new Promise(resolve => {
      try{
        const req = fn(d.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      }catch(e){ resolve(null); }
    });
  }
  function load(surah){
    if(!memory.has(surah)){
      const p = (async () => {
        const hit = await idb('readonly', s => s.get(surah));
        if(hit && hit.v === DATA_V) return hit.a;
        const res = await fetch(`data/wbw/${surah}.json`);
        if(!res.ok) throw new Error('wbw ' + res.status);
        const a = (await res.json()).a;
        idb('readwrite', s => s.put({ v: DATA_V, a }, surah));
        return a;
      })();
      memory.set(surah, p);
      p.catch(() => memory.delete(surah));
    }
    return memory.get(surah);
  }

  // একটি আরবি ব্লকের span, ডেটা ও মিল
  async function resolveBlock(block){
    const card = block.closest('[data-key]');
    const [surah, ayah] = block.classList.contains('bismillah') ? [1, 1] : card.getAttribute('data-key').split(':').map(Number);
    const spans = Array.from(block.querySelectorAll('.qw'));
    const tokens = spans.map(s => s.textContent);
    let words = (await load(surah))[ayah - 1] || [];
    if(hasBismillahPrefix(surah, ayah, tokens)) words = (await load(1))[0].concat(words);
    return { surah, ayah, spans, words, map: align(tokens, words) };
  }

  const uiLang = () => (typeof state !== 'undefined' && state.language) || 'bn';
  const L = () => uiLang() === 'bn' ? 0 : 1;
  const T = (bn, en) => [bn, en][L()];
  const meaning = w => (uiLang() === 'en' ? w[2] : w[1]) || '—';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const BLOCKS = '.ar-text, .bismillah';
  const WORD = '.ar-text .qw, .bismillah .qw';

  // ---------- তথ্য প্যানেল ----------
  let sheet = null, selected = null;

  function close(refocus){
    if(!sheet) return;
    sheet.remove(); sheet = null;
    if(selected){ selected.classList.remove('wbw-selected'); if(refocus && selected.isConnected) selected.focus({ preventScroll:true }); }
    selected = null;
  }

  function wordHtml(w){
    const [ar, bn, en, latin, bnSound, segments] = w;
    const parts = segments.map(s => describe(s, L()));
    const stems = parts.filter(p => p.root || p.lemma);
    const none = `<span class="wbw-none">${T('যাচাইকৃত তথ্য নেই','Not available')}</span>`;
    const row = (label, value) => `<div class="wbw-row"><dt>${label}</dt><dd>${value}</dd></div>`;
    return `<div class="wbw-ar" lang="ar" dir="rtl">${esc(ar)}</div><dl>` +
      row(T('বাংলা অর্থ (এই আয়াতে)','Bengali meaning (in this ayah)'),
        bn ? `<strong>${esc(bn)}</strong>` + (bn.includes('(') ? `<small>${T('বন্ধনীর অংশ প্রসঙ্গ বোঝাতে যোগ করা','Words in brackets add context')}</small>` : '') : none) +
      row(T('ইংরেজি অর্থ','English meaning'), en ? esc(en) : none) +
      row(T('উচ্চারণ','Pronunciation'), latin ? `${esc(bnSound)} <small>${T('আনুমানিক','approximate')}</small><i>${esc(latin)}</i>` : none) +
      row(T('ধাতু (جذر)','Root (جذر)'), stems.some(p => p.root)
        ? stems.filter(p => p.root).map(p => `<span class="wbw-root" lang="ar" dir="rtl">${esc(Array.from(p.root).join(' '))}</span>`).join(' ') : none) +
      row(T('মূল শব্দরূপ (lemma)','Lemma'), stems.length
        ? stems.filter(p => p.lemma).map(p => `<span lang="ar" dir="rtl">${esc(p.lemma)}</span>`).join('، ') || none : none) +
      row(T('ব্যাকরণ','Grammar'), parts.map(p => `<div class="wbw-seg"><b lang="ar" dir="rtl">${esc(p.form)}</b><span>${esc(p.text)}</span></div>`).join('')) +
      `</dl>`;
  }

  function show(span, body){
    if(!sheet){
      sheet = document.createElement('div');
      sheet.className = 'wbw-sheet';
      sheet.setAttribute('role', 'dialog');
      sheet.tabIndex = -1;
      document.body.appendChild(sheet);
    }
    if(selected) selected.classList.remove('wbw-selected');
    selected = span; span.classList.add('wbw-selected');
    sheet.setAttribute('aria-label', T('শব্দের বিস্তারিত','Word details'));
    sheet.innerHTML = `<div class="wbw-bar">
        <button type="button" data-wbw="prev">${T('আগের শব্দ','Previous')}</button>
        <button type="button" data-wbw="next">${T('পরের শব্দ','Next')}</button>
        <button type="button" data-wbw="close" aria-label="${T('বন্ধ করুন','Close')}">✕</button>
      </div>${body}`;
    sheet.scrollTop = 0;
    const r = span.getBoundingClientRect();
    if(r.bottom > sheet.getBoundingClientRect().top && window.innerWidth < 760) span.scrollIntoView({ block:'start', behavior:'smooth' });
  }

  let request = 0;
  async function open(span){
    if(!skel(span.textContent)) return;          // ওয়াকফ/সিজদা চিহ্ন কোনো শব্দ নয়
    const mine = ++request;
    const note = t => `<p class="wbw-msg">${t}</p>`;
    show(span, note(T('লোড হচ্ছে…','Loading…')));
    sheet.focus({ preventScroll:true });
    let body;
    try{
      const info = await resolveBlock(span.closest(BLOCKS));
      const ids = info.map && info.map[info.spans.indexOf(span)];
      body = ids && ids.length
        ? ids.map(i => wordHtml(info.words[i])).join('<hr>') +
          `<p class="wbw-src">${T('উৎস','Sources')}: ${T('বাংলা অর্থ','Bengali')} <a href="https://github.com/SadaqaWorks/Word-By-Word-Quran-Android" target="_blank" rel="noopener">Sadaqa Works</a>; ${T('ধাতু ও ব্যাকরণ','root and grammar')} <a href="http://corpus.quran.com" target="_blank" rel="noopener">Quranic Arabic Corpus</a>; ${T('ইংরেজি ও ল্যাটিন উচ্চারণ','English and Latin reading')} <a href="https://quran.com" target="_blank" rel="noopener">Quran.com</a></p>`
        : note(T('এই আয়াতের শব্দগুলো যাচাইকৃত তথ্যের সাথে হুবহু মেলেনি, তাই অর্থ দেখানো হচ্ছে না।','This ayah could not be matched to the verified data, so no meaning is shown.'));
    }catch(e){
      body = note(T('শব্দের তথ্য লোড হয়নি। ইন্টারনেট সংযোগ দেখে শব্দটিতে আবার ট্যাপ করুন।','Word data did not load. Check your connection and tap the word again.'));
    }
    if(mine === request && sheet) show(span, body);
  }

  function neighbour(span, step){
    const all = Array.from(document.querySelectorAll(WORD)).filter(s => s.offsetParent && skel(s.textContent));
    return all[all.indexOf(span) + step];
  }

  // ---------- Word-by-Word মোড ----------
  let on = false, seen = null;

  async function fill(block){
    try{
      const info = await resolveBlock(block);
      if(!on || !block.isConnected) return;
      block.parentNode.querySelectorAll(':scope > .wbw-note').forEach(n => n.remove());
      if(!info.map) return addNote(block, T('এই আয়াতের শব্দার্থ মেলানো যায়নি।','Word meanings could not be matched for this ayah.'));
      let last = -1;
      info.spans.forEach((span, i) => {
        const ids = info.map[i].filter(j => j > last);
        if(!ids.length) return;
        last = ids[ids.length - 1];
        span.dataset.m = ids.map(j => meaning(info.words[j])).join(' ');
      });
    }catch(e){
      if(on && block.isConnected){
        addNote(block, T('শব্দার্থ লোড হয়নি। অনলাইনে এসে মোডটি আবার চালু করুন।','Word meanings did not load. Go online and switch the mode on again.'));
      }
    }
  }
  function addNote(block, text){
    if(block.parentNode.querySelector(':scope > .wbw-note')) return;
    const n = document.createElement('div');
    n.className = 'wbw-note'; n.textContent = text;
    block.after(n);
  }
  function watch(block){
    if(!seen) return fill(block);
    seen.observe(block);
  }

  function setMode(value, save){
    on = !!value;
    document.body.classList.toggle('wbw-mode', on);
    if(save !== false && typeof IDBKV !== 'undefined') IDBKV.set('qr_wbw_mode', on ? '1' : '0');
    if(seen){ seen.disconnect(); seen = null; }
    if(on){
      if('IntersectionObserver' in window) seen = new IntersectionObserver(entries => entries.forEach(e => {
        if(e.isIntersecting){ seen.unobserve(e.target); fill(e.target); }
      }), { rootMargin:'600px' });
      document.querySelectorAll(BLOCKS).forEach(watch);
    } else {
      document.querySelectorAll('.wbw-note').forEach(n => n.remove());
    }
    syncButton();
  }

  function syncButton(){
    const b = document.getElementById('wbwModeBtn');
    if(!b) return;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
    const label = b.querySelector('span'), text = T('শব্দে শব্দে','Word by word');
    if(label && label.textContent !== text) label.textContent = text;
  }

  // নতুন রেন্ডার হওয়া আয়াত প্রস্তুত করা (দুই রিডারের কোনোটিতে কোড বদলাতে হয় না)
  function prepare(){
    document.querySelectorAll('.bismillah:not([data-wbw])').forEach(el => {
      el.innerHTML = el.textContent.trim().split(/\s+/).map((w, i) => `<span class="qw" data-widx="${i}">${esc(w)}</span>`).join(' ');
    });
    document.querySelectorAll('.ar-text:not([data-wbw]), .bismillah:not([data-wbw])').forEach(block => {
      if(!block.querySelector('.qw') || !(block.classList.contains('bismillah') || block.closest('[data-key]'))) return;
      block.setAttribute('data-wbw', '');
      block.querySelectorAll('.qw').forEach((s, i) => { s.tabIndex = i ? -1 : 0; s.setAttribute('role', 'button'); });
      if(on) watch(block);
    });
    if(selected && !selected.isConnected) close();
    syncButton();
  }

  const blurred = span => getComputedStyle(span.closest(BLOCKS)).filter !== 'none';   // মুখস্থ যাচাই চলছে

  window.addEventListener('click', e => {
    const action = e.target.closest('[data-wbw]');
    if(sheet && sheet.contains(e.target)){
      const name = action && action.getAttribute('data-wbw');
      if(name === 'close') close(true);
      else if(name){ const s = neighbour(selected, name === 'next' ? 1 : -1); if(s) open(s); }
      e.stopPropagation();
      return;
    }
    const span = e.target.closest(WORD);
    if(span && span.closest('[data-wbw]') && !blurred(span)){
      e.stopPropagation(); e.preventDefault();
      if(span === selected) close(); else open(span);
      return;
    }
    if(e.target.closest('#wbwModeBtn')){ setMode(!on); return; }
    close();
  }, true);

  window.addEventListener('keydown', e => {
    if(e.key === 'Escape' && sheet){ e.stopPropagation(); close(true); return; }
    const span = e.target.closest && e.target.closest(WORD);
    if(!span) return;
    if(e.key === 'Enter' || e.key === ' '){
      e.preventDefault(); e.stopPropagation();
      if(!blurred(span)) open(span);
    } else if(e.key === 'ArrowLeft' || e.key === 'ArrowRight'){
      const s = neighbour(span, e.key === 'ArrowLeft' ? 1 : -1);   // RTL: বাম = পরের শব্দ
      if(s){ e.preventDefault(); e.stopPropagation(); span.tabIndex = -1; s.tabIndex = 0; s.focus(); }
    }
  }, true);
  window.addEventListener('popstate', () => close());
  window.addEventListener('hashchange', () => close());

  let queued = false;
  function start(){
    new MutationObserver(() => {
      if(queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; prepare(); });
    }).observe(document.body, { childList:true, subtree:true });
    const ready = typeof IDBKV !== 'undefined' ? IDBKV.init() : Promise.resolve();
    ready.then(() => {
      prepare();
      setMode(typeof IDBKV !== 'undefined' && IDBKV.get('qr_wbw_mode') === '1', false);
    });
  }
  root.WordByWord = { isOn: () => on, setMode };
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})(typeof window !== 'undefined' ? window : globalThis);

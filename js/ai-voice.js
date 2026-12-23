// ============================================================
// AI তাফসীর সহকারী — ভয়েস কথোপকথন + উত্তর পড়ে শোনানো
// মাইক → লেখা (ব্রাউজারের SpeechRecognition; না থাকলে রেকর্ড করে /api/ai-voice)
// → আগের sendAiTafsirQuestion() → উত্তর → কণ্ঠ (ডিভাইস ভয়েস; না থাকলে
// /api/ai-voice থেকে স্ট্রিম হওয়া Gemini TTS)। কোনো API key এখানে নেই।
// ============================================================
(function(){
  const $ = (id) => document.getElementById(id);
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const AC = window.AudioContext || window.webkitAudioContext;
  const synth = window.speechSynthesis;
  const canRecord = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder && AC);
  const kv = {
    get(k){ try{ return IDBKV.get(k); }catch(e){ return null; } },
    set(k, v){ try{ IDBKV.set(k, v); }catch(e){} }
  };
  const muted = () => kv.get('qb_ait_voice_muted') === '1';
  const toast = (m) => { if(typeof showToast === 'function') showToast(m); };

  const PERM = 'মাইক্রোফোনের অনুমতি দেওয়া নেই। ব্রাউজার সেটিংস থেকে অনুমতি দিন।';
  const NOMIC = 'মাইক্রোফোন পাওয়া যায়নি বা অন্য অ্যাপ ব্যবহার করছে।';
  const NET = 'ভয়েস সার্ভিসে সংযোগ হয়নি। ইন্টারনেট পরীক্ষা করে আবার চেষ্টা করুন।';
  const SILENT = 'কোনো কথা শোনা যায়নি — আবার শুরু করতে মাইক চাপুন।';
  const GATE = 'আরও প্রশ্ন করতে সাইন ইন করুন।';
  const LABEL = {
    listening: 'শুনছি… বলুন', hearing: 'আপনি বলছেন…', thinking: 'উত্তর তৈরি হচ্ছে…',
    speaking: 'উত্তর বলা হচ্ছে…', paused: 'বিরতিতে আছে'
  };

  let talking = false;      // ভয়েস-কথোপকথন মোড চালু কিনা
  let state = 'idle';
  let mic = null;           // চলতি শোনার সেশন { stop() }
  let play = null;          // চলতি অডিও { stop(), pause(), resume() }
  let stopBargeWatch = null;
  let ctx = null, silent = 0, primed = false, useRecorder = !SR;

  const audioCtx = () => ctx || (ctx = new AC());

  function setState(s, msg){
    state = s;
    const bar = $('aitVoiceBar');
    if(!bar) return;
    bar.dataset.state = s;
    bar.hidden = s === 'idle' && !msg;
    $('aitVoiceText').textContent = msg || LABEL[s] || '';
    const pause = $('aitVoicePause');
    pause.hidden = !(s === 'speaking' || s === 'paused');
    pause.innerHTML = `<i class="fa-solid fa-${s === 'paused' ? 'play' : 'pause'}"></i>`;
    pause.setAttribute('aria-label', s === 'paused' ? 'আবার চালান' : 'বিরতি');
    const btn = $('aitMicBtn');
    if(btn){
      btn.dataset.state = talking ? s : 'off';
      btn.setAttribute('aria-pressed', String(talking));
    }
  }

  async function api(body, signal){
    const auth = await aiTafsirAuthPayload();
    return fetch('/api/ai-voice', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, ...auth }), signal
    });
  }

  // ---------- লেখা → ভাষাভিত্তিক ছোট টুকরা ----------
  const A = '\\u0600-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF';
  const RUNS = new RegExp(`[${A}](?:[${A}\\s]*[${A}])?|[^${A}]+`, 'g');
  const ARABIC = new RegExp(`[${A}]`);
  const SPEAKABLE = /[\p{L}\p{N}]/u;
  // শুধু ফরম্যাটিং চিহ্ন বাদ যায় — উত্তরের শব্দ অপরিবর্তিত থাকে
  const clean = (t) => String(t || '').replace(/\*\*|__|`/g, '').replace(/^\s*(?:[-*•#>]+)\s+/gm, '').trim();

  function segments(text){
    const out = [];
    for(const run of clean(text).match(RUNS) || []){
      for(const piece of run.match(/[^।.!?؟\n]{1,180}(?:[।.!?؟\n]+|(?=\s)|$)|\S+/g) || []){
        if(!SPEAKABLE.test(piece)) continue;
        // ভাষা প্রতিটি বাক্যে আলাদা করে ঠিক হয় (বাংলার পরে ইংরেজি বাক্য থাকলেও)
        const lang = ARABIC.test(piece) ? 'ar' : /[\u0980-\u09FF]/.test(piece) ? 'bn' : /[a-z]/i.test(piece) ? 'en' : 'bn';
        out.push({ text: piece.trim(), lang });
      }
    }
    return out;
  }

  function voiceFor(lang){
    const list = synth ? synth.getVoices() : [];
    const code = (v) => v.lang.toLowerCase().replace('_', '-');
    const best = { bn: 'bn-bd', en: 'en-us', ar: 'ar-sa' }[lang];
    return list.find((v) => code(v) === best) || list.find((v) => code(v).startsWith(lang));
  }

  // ---------- অডিও: ডিভাইস ভয়েস ----------
  function devicePlayer(segs, onEnd){
    let i = 0, run = 0, current = null;
    const next = () => {
      const id = ++run;
      if(i >= segs.length){ setTimeout(() => { if(id === run) onEnd(); }, 0); return; }
      const u = current = new SpeechSynthesisUtterance(segs[i].text); // রেফারেন্স রাখা হয়, নাহলে Chrome onend হারায়
      u.voice = voiceFor(segs[i].lang);
      u.lang = u.voice.lang;
      u.onend = () => { if(id === run){ i++; next(); } };
      u.onerror = (e) => {
        if(id !== run) return;
        if(e.error === 'not-allowed') return onEnd('অডিও চালু করতে "শুনুন" বাটন চাপুন।');
        i++; next();
      };
      synth.speak(u);
    };
    synth.cancel();
    next();
    // Android-এ speechSynthesis.pause() কাজ করে না, তাই cancel করে একই বাক্য থেকে আবার শুরু
    const halt = () => { run++; synth.cancel(); };
    return { stop: halt, pause: halt, resume: next };
  }

  // ---------- অডিও: সার্ভার থেকে স্ট্রিম হওয়া 24kHz PCM ----------
  function serverPlayer(text, segs, onEnd){
    const c = audioCtx(), abort = new AbortController(), live = new Set();
    let at = 0, loaded = false, stopped = false, inner = null;
    const check = () => { if(loaded && !live.size && !stopped) onEnd(); };
    const schedule = (bytes) => {
      const n = bytes.length >> 1;
      if(!n || stopped) return;
      const view = new DataView(bytes.buffer, bytes.byteOffset);
      const buf = c.createBuffer(1, n, 24000), ch = buf.getChannelData(0);
      for(let k = 0; k < n; k++) ch[k] = view.getInt16(k * 2, true) / 32768;
      const src = c.createBufferSource();
      src.buffer = buf;
      src.connect(c.destination);
      at = Math.max(at, c.currentTime + 0.08);
      src.start(at);
      at += buf.duration;
      live.add(src);
      src.onended = () => { live.delete(src); check(); };
    };
    c.resume();
    (async () => {
      const res = await api({ action: 'tts', text }, abort.signal);
      if(!res.ok || !res.body) throw new Error('tts ' + res.status);
      const reader = res.body.getReader();
      let held = new Uint8Array(0);
      for(;;){
        const { value, done } = await reader.read();
        if(done) break;
        const bytes = new Uint8Array(held.length + value.length);
        bytes.set(held); bytes.set(value, held.length);
        if(bytes.length < 9600){ held = bytes; continue; } // অন্তত ০.২ সেকেন্ড জমিয়ে চালানো
        const even = bytes.length - (bytes.length % 2);
        schedule(bytes.subarray(0, even));
        held = bytes.slice(even);
      }
      schedule(held);
      if(!at) throw new Error('empty audio');
      loaded = true;
      check();
    })().catch(() => {
      if(stopped) return;
      if(at){ loaded = true; check(); return; }
      const some = synth ? segs.filter((s) => voiceFor(s.lang)) : [];
      if(some.length){
        if(some.length < segs.length) toast('কিছু অংশের ভাষার ভয়েস এই ডিভাইসে নেই।');
        inner = devicePlayer(some, onEnd);
      } else onEnd('এখন অডিও চালানো যাচ্ছে না — পরে "শুনুন" চাপুন।');
    });
    return {
      stop(){
        stopped = true;
        abort.abort();
        live.forEach((s) => { s.onended = null; try{ s.stop(); }catch(e){} });
        if(inner) inner.stop();
        c.resume();
      },
      pause(){ inner ? inner.pause() : c.suspend(); },
      resume(){ inner ? inner.resume() : c.resume(); }
    };
  }

  function stopBarge(){ if(stopBargeWatch) stopBargeWatch(); stopBargeWatch = null; }
  function stopAudio(){ stopBarge(); if(play){ const p = play; play = null; p.stop(); } }
  function stopMic(){ if(mic){ const m = mic; mic = null; m.stop(); } }

  function afterSpeech(msg){
    play = null;
    stopBarge();
    if(msg) toast(msg);
    if(talking) listen(); else setState('idle');
  }

  function speak(text){
    stopMic();
    stopAudio();
    const segs = segments(text);
    if(!segs.length) return afterSpeech();
    setState('speaking');
    if(synth && segs.every((s) => voiceFor(s.lang))) play = devicePlayer(segs, afterSpeech);
    else if(AC) play = serverPlayer(clean(text), segs, afterSpeech);
    else return afterSpeech('এই ব্রাউজারে অডিও চালানো যায় না।');
    if(talking) watchForBargeIn();
  }

  // ---------- মাইক ----------
  const openMic = () => navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
  });

  function watchLevel(stream, onLevel){
    const c = audioCtx();
    c.resume();
    const src = c.createMediaStreamSource(stream), an = c.createAnalyser();
    an.fftSize = 1024;
    src.connect(an);
    const data = new Float32Array(an.fftSize);
    const timer = setInterval(() => {
      an.getFloatTimeDomainData(data);
      onLevel(Math.sqrt(data.reduce((sum, x) => sum + x * x, 0) / data.length));
    }, 50);
    return () => { clearInterval(timer); src.disconnect(); stream.getTracks().forEach((t) => t.stop()); };
  }

  // উত্তর চলাকালে কথা বললে থামিয়ে শোনা শুরু (মাইক বাটন চাপলেও থামে)
  async function watchForBargeIn(){
    const mine = play;
    if(!canRecord) return;
    try{
      const stream = await openMic();
      if(play !== mine || !talking) return stream.getTracks().forEach((t) => t.stop());
      let n = 0, base = 0, loud = 0;
      stopBargeWatch = watchLevel(stream, (v) => {
        if(state !== 'speaking') return;
        if(++n <= 14){ base = Math.max(base, v); return; } // প্রথম ০.৭ সেকেন্ড: স্পিকারের প্রতিধ্বনির মাত্রা
        loud = v > Math.max(0.07, base * 1.8) ? loud + 1 : 0;
        if(loud >= 6) listen();
      });
    }catch(e){ /* barge-in ঐচ্ছিক — বাটন দিয়ে থামানো যায় */ }
  }

  function listen(){
    if(!talking) return;
    stopMic();
    stopAudio();
    if(aiTafsirGateActive) return end(GATE);
    setState('listening');
    if(useRecorder) listenRecorder(); else listenBrowser();
  }

  function retry(){
    if(++silent >= 3) return end(SILENT);
    setTimeout(() => { if(talking && !mic && !play && !aiTafsirBusy) listen(); }, 250);
  }

  function listenBrowser(){
    const r = new SR();
    let finalText = '', failed = '';
    const session = mic = { stop(){ try{ r.abort(); }catch(e){} } };
    r.lang = $('aitVoiceLang').value;
    r.interimResults = true;
    r.continuous = false;
    r.onspeechstart = () => { if(mic === session) setState('hearing'); };
    r.onresult = (e) => {
      if(mic !== session) return;
      const text = Array.from(e.results, (res) => res[0].transcript).join('');
      $('aiTafsirInput').value = text;
      aiTafsirResizeInput();
      finalText = text.trim(); // কিছু ব্রাউজার (iOS) isFinal দেয় না — শেষ লেখাটাই রাখা হয়
      setState('hearing');
    };
    r.onerror = (e) => { failed = e.error; };
    r.onend = () => {
      if(mic !== session) return;
      mic = null;
      if(finalText && (!failed || failed === 'no-speech')) return submit(finalText);
      if(failed === 'not-allowed') return end(PERM);
      if(failed === 'audio-capture') return end(NOMIC);
      if(['network', 'service-not-allowed', 'language-not-supported'].includes(failed)){
        if(!canRecord) return end(NET);
        useRecorder = true;
        return listen();
      }
      retry();
    };
    try{ r.start(); }catch(e){ mic = null; end(NOMIC); }
  }

  async function listenRecorder(){
    let release = () => {};
    const session = mic = { stop(){ release(); } };
    let stream;
    try{ stream = await openMic(); }
    catch(e){
      if(mic === session){ mic = null; end(e.name === 'NotAllowedError' || e.name === 'SecurityError' ? PERM : NOMIC); }
      return;
    }
    if(mic !== session) return stream.getTracks().forEach((t) => t.stop());
    const recorder = new MediaRecorder(stream), parts = [];
    let heard = false, quiet = 0, n = 0;
    const finish = () => { if(recorder.state === 'recording') recorder.stop(); };
    const unwatch = watchLevel(stream, (v) => {
      n++;
      if(v > 0.03){ if(!heard) setState('hearing'); heard = true; quiet = 0; } else quiet++;
      // ১.২ সেকেন্ড বিরতি = কথা শেষ; ৮ সেকেন্ড নীরবতা; সর্বোচ্চ ৩০ সেকেন্ড
      if((heard && quiet > 24) || (!heard && n > 160) || n > 600) finish();
    });
    release = () => { unwatch(); finish(); };
    recorder.ondataavailable = (e) => parts.push(e.data);
    recorder.onstop = async () => {
      unwatch();
      if(mic !== session) return;
      if(!heard){ mic = null; return retry(); }
      setState('thinking');
      try{
        const res = await api({ action: 'stt', audio: await toWavBase64(new Blob(parts, { type: recorder.mimeType })) });
        const data = await res.json().catch(() => ({}));
        if(mic !== session) return;
        mic = null;
        if(!res.ok) return end(res.status === 429 ? 'আজকের ভয়েস সীমা শেষ। লিখে প্রশ্ন করুন।' : NET);
        if(data.text) submit(data.text); else retry();
      }catch(e){
        if(mic === session){ mic = null; end(NET); }
      }
    };
    recorder.start();
  }

  // যেকোনো ব্রাউজারের রেকর্ডিং → 16kHz mono WAV
  async function toWavBase64(blob){
    const decoded = await audioCtx().decodeAudioData(await blob.arrayBuffer());
    const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000);
    const node = off.createBufferSource();
    node.buffer = decoded;
    node.connect(off.destination);
    node.start();
    const pcm = (await off.startRendering()).getChannelData(0);
    const v = new DataView(new ArrayBuffer(44 + pcm.length * 2));
    const tag = (at, s) => [...s].forEach((ch, i) => v.setUint8(at + i, ch.charCodeAt(0)));
    tag(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); tag(8, 'WAVEfmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    tag(36, 'data'); v.setUint32(40, pcm.length * 2, true);
    pcm.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
    const bytes = new Uint8Array(v.buffer);
    let bin = '';
    for(let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  function submit(text){
    silent = 0;
    setState('thinking');
    if(aiTafsirBusy) return;
    if(aiTafsirGateActive) return end(GATE);
    $('aiTafsirInput').value = text.slice(0, AIT_MAX_CHARS);
    sendAiTafsirQuestion(); // আগের চ্যাট-পাইপলাইন — একই প্রসঙ্গ, সীমা ও হিস্ট্রি
  }

  function end(msg){
    talking = false;
    stopMic();
    stopBarge();
    if(play) setState(state === 'paused' ? 'paused' : 'speaking'); else setState('idle', msg);
  }

  function reset(){
    talking = false;
    silent = 0;
    stopMic();
    stopAudio();
    setState('idle');
  }

  // ব্রাউজারের autoplay নিয়ম: ব্যবহারকারীর ট্যাপ/কী-প্রেসে অডিও আনলক
  function unlock(){
    try{
      if(AC && audioCtx().state === 'suspended' && state !== 'paused') audioCtx().resume();
      if(!primed && synth && !synth.speaking){ synth.speak(new SpeechSynthesisUtterance('')); primed = true; }
    }catch(e){}
  }

  // ---------- js/ai-tafsir.js থেকে ডাকা হয় ----------
  window.aiVoiceReset = reset;
  window.aiVoiceOnReply = (answer) => {
    if(answer === null){
      if(talking) end('উত্তর পাওয়া যায়নি — আবার চেষ্টা করতে মাইক চাপুন।');
      return;
    }
    if($('aiTafsirModal').style.display === 'none') return;
    if(muted()){ if(talking) listen(); return; }
    speak(answer);
  };
  window.aiVoiceActions = (copyBtn, text) => {
    const row = document.createElement('div');
    row.className = 'ait-actions';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ait-copy-btn ait-listen-btn';
    btn.setAttribute('aria-label', 'উত্তর শুনুন');
    btn.innerHTML = '<i class="fa-solid fa-volume-high"></i> শুনুন';
    btn.onclick = () => { unlock(); speak(text); };
    row.append(copyBtn, btn);
    return row;
  };

  document.addEventListener('DOMContentLoaded', () => {
    const modal = $('aiTafsirModal'), send = $('aiTafsirSend'), input = $('aiTafsirInput');
    const inputBar = modal && modal.querySelector('.ait-inputbar');
    const headActions = modal && modal.querySelector('.ait-head-actions');
    if(!inputBar || !headActions || !send || !input) return;
    if(synth) synth.getVoices(); // ভয়েস-তালিকা আগে থেকে লোড

    const bar = document.createElement('div');
    bar.className = 'ait-voicebar';
    bar.id = 'aitVoiceBar';
    bar.hidden = true;
    bar.innerHTML = `<span class="ait-voice-dot" aria-hidden="true"></span>
      <span class="ait-voice-text" id="aitVoiceText" role="status"></span>
      <select id="aitVoiceLang" aria-label="কথা বলার ভাষা"><option value="bn-BD">বাংলা</option><option value="en-US">English</option><option value="ar-SA">العربية</option></select>
      <button type="button" id="aitVoicePause" hidden></button>
      <button type="button" id="aitVoiceStop" aria-label="ভয়েস বন্ধ করুন"><i class="fa-solid fa-xmark"></i></button>`;
    inputBar.before(bar);

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.id = 'aitMuteBtn';
    muteBtn.className = 'app-modal-back ait-head-btn';
    const paintMute = () => {
      const label = muted() ? 'কণ্ঠ চালু করুন' : 'কণ্ঠ বন্ধ করুন';
      muteBtn.innerHTML = `<i class="fa-solid fa-${muted() ? 'volume-xmark' : 'volume-high'}"></i>`;
      muteBtn.setAttribute('aria-label', label);
      muteBtn.setAttribute('aria-pressed', String(muted()));
      muteBtn.title = label;
    };
    paintMute();
    headActions.prepend(muteBtn);
    muteBtn.onclick = () => {
      kv.set('qb_ait_voice_muted', muted() ? '0' : '1');
      paintMute();
      if(muted() && play){ stopAudio(); if(talking) listen(); else setState('idle'); }
    };

    // Android অ্যাপে (WebView) মাইক অনুমতি নেই, তাই সেখানে শুধু কণ্ঠ-উত্তর
    const native = !!(window.QR_PLATFORM && window.QR_PLATFORM.isNative);
    if(!native && (SR || canRecord)){
      const micBtn = document.createElement('button');
      micBtn.type = 'button';
      micBtn.id = 'aitMicBtn';
      micBtn.className = 'ait-mic-btn';
      micBtn.dataset.state = 'off';
      micBtn.setAttribute('aria-label', 'ভয়েসে কথা বলুন');
      micBtn.setAttribute('aria-pressed', 'false');
      micBtn.innerHTML = '<i class="fa-solid fa-microphone"></i>';
      send.before(micBtn);
      micBtn.onclick = () => {
        unlock();
        if(talking && !play){ // দ্বিতীয়বার চাপলে ভয়েস-মোড বন্ধ
          if(state === 'thinking' && aiTafsirAbortController) aiTafsirAbortController.abort();
          return reset();
        }
        silent = 0;
        talking = true; // উত্তর চলাকালে চাপলে থামিয়ে শোনা শুরু
        listen();
      };
    }

    $('aitVoiceStop').onclick = reset;
    $('aitVoicePause').onclick = () => {
      if(!play) return;
      if(state === 'paused'){ setState('speaking'); play.resume(); }
      else { setState('paused'); play.pause(); }
    };
    const lang = $('aitVoiceLang');
    lang.onchange = () => { kv.set('qb_ait_voice_lang', lang.value); if(talking && mic) listen(); };

    modal.addEventListener('click', unlock, true);
    modal.addEventListener('keydown', unlock, true);
    send.addEventListener('click', () => { if(talking && mic){ stopMic(); setState('thinking'); } }, true);
    input.addEventListener('keydown', () => { if(talking && mic) end(); });
    new MutationObserver(() => {
      if(modal.style.display === 'none') return reset();
      lang.value = kv.get('qb_ait_voice_lang') || 'bn-BD';
      paintMute();
    }).observe(modal, { attributes: true, attributeFilter: ['style'] });
    document.addEventListener('visibilitychange', () => { if(document.hidden && talking) end(); });
    window.addEventListener('offline', () => { if(talking) end(NET); });
  });
})();

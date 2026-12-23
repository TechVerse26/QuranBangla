// ভয়েস ব্যাকএন্ড: TTS (স্ট্রিমিং PCM) ও STT। ai-tafsir এর একই GEMINI_API_KEY ও FIREBASE_SERVICE_ACCOUNT
// ব্যবহার করে — key কখনো ব্রাউজারে যায় না। দৈনিক সীমা: ai_voice_usage কালেকশন।
const admin = require('firebase-admin');

let initError = null;
if (!admin.apps.length) {
  try {
    const svc = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '');
    if (typeof svc.private_key === 'string') svc.private_key = svc.private_key.replace(/\\n/g, '\n');
    admin.initializeApp({ credential: admin.credential.cert(svc) });
  } catch (e) { initError = e; }
}

const TTS_MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'];
const STT_MODELS = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-flash-latest'];
const LIMITS = { user: 80, guest: 12, everyone: 1000 }; // প্রতিদিনের ভয়েস-রিকোয়েস্ট

const gemini = (model, method, body) =>
  fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify(body),
  });

async function takeQuota(idToken, deviceId) {
  let id = null, guest = false;
  if (idToken) {
    try { id = `uid_${(await admin.auth().verifyIdToken(idToken)).uid}`; } catch (e) { /* guest হিসেবে */ }
  }
  if (!id) {
    if (typeof deviceId !== 'string' || !/^[\w-]{6,80}$/.test(deviceId)) return 401;
    id = `dev_${deviceId}`;
    guest = true;
  }
  const db = admin.firestore();
  const day = new Date().toISOString().slice(0, 10);
  const mine = db.collection('ai_voice_usage').doc(`${id}_${day}`);
  const all = db.collection('ai_voice_usage').doc(`all_${day}`);
  return db.runTransaction(async (tx) => {
    const a = await tx.get(mine);
    const b = await tx.get(all);
    const used = a.exists ? a.data().count : 0;
    const total = b.exists ? b.data().count : 0;
    if (used >= (guest ? LIMITS.guest : LIMITS.user) || total >= LIMITS.everyone) return 429;
    tx.set(mine, { count: used + 1 });
    tx.set(all, { count: total + 1 });
    return 200;
  });
}

async function speech(text, res) {
  for (const model of TTS_MODELS) {
    let started = false;
    try {
      const upstream = await gemini(model, 'streamGenerateContent?alt=sse', {
        contents: [{ role: 'user', parts: [{ text }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: process.env.GEMINI_TTS_VOICE || 'Kore' } } },
        },
      });
      if (!upstream.ok) {
        console.error(`ai-voice tts ${model}: ${upstream.status}`, (await upstream.text()).slice(0, 300));
        continue;
      }
      const decoder = new TextDecoder();
      let pending = '';
      for await (const chunk of upstream.body) {
        pending += decoder.decode(chunk, { stream: true });
        const lines = pending.split('\n');
        pending = lines.pop();
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const parts = JSON.parse(line.slice(5))?.candidates?.[0]?.content?.parts || [];
          for (const part of parts) {
            if (!part.inlineData) continue;
            let pcm = Buffer.from(part.inlineData.data, 'base64');
            if (pcm.subarray(0, 4).toString() === 'RIFF') pcm = pcm.subarray(pcm.indexOf('data') + 8);
            if (!started) {
              res.writeHead(200, { 'Content-Type': 'audio/L16;rate=24000', 'Cache-Control': 'no-store' });
              started = true;
            }
            res.write(pcm);
          }
        }
      }
      if (started) return res.end();
    } catch (e) {
      console.error(`ai-voice tts ${model}:`, e.message);
      if (started) return res.end();
    }
  }
  return res.status(502).json({ error: 'upstream_error' });
}

async function transcribe(audio, res) {
  for (const model of STT_MODELS) {
    try {
      const upstream = await gemini(model, 'generateContent', {
        contents: [{ role: 'user', parts: [
          { inlineData: { mimeType: 'audio/wav', data: audio } },
          { text: 'Transcribe the speech exactly as spoken, in its own language and script (Bangla, English or Arabic). Output only the transcript. If there is no speech, output nothing.' },
        ] }],
      });
      if (!upstream.ok) continue;
      const data = await upstream.json();
      const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
      return res.status(200).json({ text });
    } catch (e) { console.error(`ai-voice stt ${model}:`, e.message); }
  }
  return res.status(502).json({ error: 'upstream_error' });
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  if (!process.env.GEMINI_API_KEY || initError || !admin.apps.length) {
    return res.status(500).json({ error: 'not_configured' });
  }
  const { action, text, audio, idToken, deviceId } = req.body || {};
  const input = action === 'tts' ? text : action === 'stt' ? audio : null;
  if (typeof input !== 'string' || !input.trim() || input.length > (action === 'tts' ? 8000 : 1500000)) {
    return res.status(400).json({ error: 'bad_request' });
  }
  try {
    const status = await takeQuota(idToken, deviceId);
    if (status !== 200) return res.status(status).json({ error: status === 429 ? 'rate_limited' : 'unauthorized' });
    return action === 'tts' ? await speech(input, res) : await transcribe(input, res);
  } catch (e) {
    console.error('ai-voice: unexpected error', e);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ── 跟读：点一下才录音，在本机认出来就算 ──────────────────────────────────
// 只走本机的语音识别（SenseVoice，用户在 Forsion 里下载过才有），明确不许退到云端：录音不出这台电脑，也不花额度。
// 录音只在内存里，换题就丢。识别经常听错单个的词，所以念的是一整句例句，没听出来只请再念一次，不算错、不记进度。
const SPEAK_LANGS = ['en', 'ja', 'ko'] // 词书的九种语言里，本机识别认得的
const mic = { ready: null, take: null, turn: 0, mine: '', audio: null, level: Array(13).fill(0) }
const waves = new Set() // 画波形的几处
/** 本机识别能不能用。模型可能刚下好、刚删掉，所以每次开始一组、打开「练习方式」都重问。 */
async function micCheck() {
  let ok = false
  try { ok = !!(navigator.mediaDevices?.getUserMedia && window.tangu?.transcribeAudio && (await window.tangu.asrLocalStatus?.())?.ready) } catch { /* 问不到就当没有 */ }
  if (S.gone || ok === mic.ready) return
  mic.ready = ok; redraw()
}
/** 开始收音。返回 { stop() → { audioBase64, url, peak }, cancel() }；level 每 60 毫秒报一次响度；等到权限时 gone() 已经是真的，就不录。 */
const MIC = { async open(level, gone) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true }), off = () => stream.getTracks().forEach((k) => k.stop())
  try {
    if (gone()) throw new Error('gone')
    const ac = new AudioContext(), an = ac.createAnalyser(), buf = new Float32Array(1024), rec = new MediaRecorder(stream), parts = []; ac.createMediaStreamSource(stream).connect(an); an.fftSize = 1024
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
    const ended = new Promise((r) => { rec.onstop = r }), timer = setInterval(() => { an.getFloatTimeDomainData(buf); level(Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length)) }, 60)
    const close = () => { clearInterval(timer); try { if (rec.state !== 'inactive') rec.stop() } finally { off(); void ac.close().catch(() => {}) } }
    rec.onerror = close; rec.start()
    return { cancel: close, async stop() {
      close(); await ended
      const blob = new Blob(parts, { type: rec.mimeType }), dec = new AudioContext(), sound = await dec.decodeAudioData(await blob.arrayBuffer()).finally(() => dec.close().catch(() => {}))
      const at = new OfflineAudioContext(1, Math.max(1, Math.round(sound.duration * 16000)), 16000), src = at.createBufferSource(); src.buffer = sound; src.connect(at.destination); src.start()
      const pcm = (await at.startRendering()).getChannelData(0)
      return { audioBase64: core.wav64(pcm, 16000), url: URL.createObjectURL(blob), peak: pcm.reduce((a, v) => Math.max(a, Math.abs(v)), 0) }
    } }
  } catch (e) { off(); throw e }
} }
/** 换题、离开、卸载、标成太简单：马上关麦克风，录的那段也丢掉。还在等权限的，等到了也不录。 */
function micStop() {
  mic.turn++; mic.take?.cancel(); mic.take = null; mic.audio?.pause(); mic.audio = null; if (mic.mine) URL.revokeObjectURL(mic.mine); mic.mine = ''
  if (study.q?.sp === 'rec' || study.q?.sp === 'wait') study.q.sp = ''
}
const SP_MAX = 15000, SP_QUIET = 900, SP_NONE = 6000 // 最长录多久；念完后静多久算念完；一直没声音多久就停
/** 单词页还看得见、还在答题。切到别的视图时页面还挂着，只有这里知道。 */
const atHand = () => S.phase === 'ready' && S.page === 'learn' && (!mainBox || mainBox.checkVisibility({ visibilityProperty: true }))
/** 开始录 / 念完了。q.sp：'' 没开始、rec 在录、wait 在听、miss 没听出来、no* 录不了的原因。 */
async function speakGo() {
  const q = study.q, x = study.word(); if (!q || !core.KINDS[q.kind].aloud || q.phase !== 'ask' || q.sp === 'wait') return
  if (q.sp === 'rec') { if (mic.take) return mic.finish(); micStop(); return redraw() } // 还在等权限：不录了
  micStop(); hush()
  const my = mic.turn, old = () => S.gone || mic.turn !== my || study.q !== q, fail = (k) => { if (old()) return; q.sp = k; redraw() }
  const gone = () => { if (!old() && !atHand()) { micStop(); redraw() } return old() }
  let t0 = 0, heard = 0, floor = 1, done = false // t0 从录上的那一刻算，等权限的时间不算
  q.sp = 'rec'; mic.level.fill(0); redraw()
  mic.finish = async () => {
    const take = mic.take; if (done || !take) return
    done = true; mic.take = null; const got = take.stop(); q.sp = 'wait'; redraw() // 先关麦克风再重画
    let r; try { r = await got } catch (e) { console.warn('[vocab] 录音读不出来', e); return fail('noRec') }
    if (old()) return URL.revokeObjectURL(r.url)
    mic.mine = r.url
    if (r.peak < 0.005) return fail('noSound')
    let text; try { text = await window.tangu.transcribeAudio({ audioBase64: r.audioBase64, mime: 'audio/wav', backend: 'local', language: x.lang }) } catch (e) { console.warn('[vocab] 没认出来', e); void micCheck(); return fail('noAsr') }
    if (old()) return
    if (core.heard(x, typeof text === 'string' ? text : text?.text)) { q.sp = 'ok'; study.settle('said') } else fail('miss')
  }
  try {
    const take = await MIC.open((v) => {
      if (done || gone()) return
      mic.level.push(Math.min(1, v * 8)); mic.level.shift(); for (const f of waves) f()
      const now = Date.now(); t0 ||= now; floor = Math.min(floor, v); if (v > Math.max(0.015, floor * 3)) heard = now
      if (now - t0 > SP_MAX || (heard ? now - heard > SP_QUIET : now - t0 > SP_NONE)) void mic.finish()
    }, gone)
    if (old()) return take.cancel()
    mic.take = take
  } catch (e) { console.warn('[vocab] 麦克风打不开', e?.name); fail(e?.name === 'NotAllowedError' ? 'noPerm' : e?.name === 'NotFoundError' ? 'noMic' : 'noRec') }
}
/** 听自己刚录的那段。 */
function speakMine() { if (!mic.mine) return; hush(); mic.audio?.pause(); mic.audio = new Audio(mic.mine); void mic.audio.play().catch(() => {}) }

// 单词模式的引擎半：出词单、出词卡两个工具，和给界面半的本机路由。存取在 list.mjs，给模型的规则在 modes/words.md。
// 工具只在单词模式的对话里出现，别的对话看不见。
import { createLists, ListError, MAX_ADD } from './list.mjs'

const id = 'vocab'
const code = (e) => (e instanceof ListError ? e.message : 'unavailable')
const SAY = {
  damaged: 'The word list file of this chat cannot be read. Nothing was changed and the file was kept. Tell the user to start a new word list; do not retry.',
  newer: 'This word list was written by a newer version of the Words plugin. Nothing was changed. Tell the user to update the plugin; do not retry.',
  language: 'Unknown language. Use one of: en, ja, fr, de, es, it, pt, ko, ru.',
  no_language: 'Give `language` when you start a list, and `name` for its title.',
  other_language: 'This list is in another language. Nothing was changed. Use start_over if the user wants a new list, otherwise keep the language of this list.',
  many: `At most ${MAX_ADD} words per call. Nothing was changed. Send them in smaller batches.`,
  args: 'Some arguments are missing or have the wrong type. Nothing was changed.',
  kana: 'For Japanese, `reading` must be kana. No card was shown. Call again with the kana reading.',
  write: 'The word list could not be written to disk. Nothing was changed. Tell the user; do not retry more than once.',
  disabled: 'The Words plugin is turned off.',
  unavailable: 'The word list is unavailable right now. Nothing was changed.',
}
const toolError = (e) => `Error: ${SAY[code(e)] || SAY.unavailable}`
const inMode = (c) => c?.modeFace?.plugin === id, listing = (c) => c?.sessionId === '__list__' && !c.runOrigin && !c.remote
const words = (description) => ({ type: 'array', items: { type: 'string' }, description })

export default {
  activate(ctx) {
    const dir = ctx.paths.bundleDataDir || ctx.paths.dataDir
    if (!dir) return
    const lists = createLists(dir), enabled = () => ctx.sdk.pluginStore.isPluginEnabledSync(id)
    const isEnabledFor = (profile, c) => !!profile.capabilities.hostExec && enabled() && (inMode(c) || listing(c))
    const run = (fn) => async (args, c) => { try { return enabled() ? JSON.stringify(await fn(args || {}, c)) : toolError(new ListError('disabled')) } catch (e) { return toolError(e) } }
    const tool = (name, description, parameters, fn) => ({
      name, mode: 'both', isEnabledFor, capabilities: { sideEffect: 'write', parallel: false }, // 只写自己的数据文件，参数里没有路径
      definition: { type: 'function', function: { name, description, parameters: { type: 'object', additionalProperties: false, ...parameters } } }, execute: run(fn),
    })

    const list = tool('word_list', "Change this chat's word list: add words, remove words, or start a new list. The user sees the list next to the chat and can untick words in it. The result has the number of ticked words, which words were left out and why, and `order`: the words by position as the user sees them.", {
      properties: {
        name: { type: 'string', description: "Short title for the list in the user's language, at most 12 characters. Give it when you start a list." },
        language: { type: 'string', description: 'Language of the words: en, ja, fr, de, es, it, pt, ko or ru. Required when you start a list.' },
        add: { type: 'array', maxItems: MAX_ADD, description: 'Words to add, 10 per call. A word already in the list is replaced by the new entry.', items: { type: 'array', items: { type: 'string' }, description: '[word, reading, part of speech, meaning, example]' } },
        remove: words('Words to take out of the list, spelled as in the list.'),
        bring_back: words('Words the user removed or unticked before and now asks for again. For a word that is no longer in the list, also give it in `add`.'),
        include_learned: { type: 'boolean', description: 'True only when the user asks to include words they have already learned.' },
        start_over: { type: 'boolean', description: 'True to replace the whole list with a new one. Only when the user clearly wants a different list.' },
      },
    }, (a, c) => lists.edit(c.sessionId, a))

    const card = tool('word_card', 'Show a card for one word: the user can hear it, keep it in their word book, or pin the card. Use it when the user asks about a word.', {
      required: ['word', 'language', 'meaning'],
      properties: {
        word: { type: 'string', description: 'Dictionary form; French, German, Spanish, Italian and Portuguese nouns with their article, English words without.' }, language: { type: 'string', description: 'Language of the word: en, ja, fr, de, es, it, pt, ko or ru.' },
        reading: { type: 'string', description: 'Kana for Japanese, IPA without slashes for other languages.' }, part_of_speech: { type: 'string', description: 'Short label such as n. v. adj.' },
        meaning: { type: 'string', description: "In the user's language, at most 30 characters." }, example: { type: 'string', description: "One natural sentence in the word's language that contains the word." },
      },
    }, (a) => lists.look(a))

    ctx.registerPlugin({
      id, name: '单词模式', nameEn: 'Words mode', description: '单词模式：在对话里挑词、改词单、讲一个词。', descriptionEn: 'Words mode: pick words, change the list and ask about a word in a chat.',
      defaultEnabled: true, scopes: ['global'], settings: { fields: [] }, toolProvider: { id: `plugin:${id}`, tools: () => [list, card] },
    })

    // 界面半读词单、勾选、改名；只在本机（宿主的 scoped routes 拒远端）
    ctx.registerScopedRoutes((router) => {
      const on = (fn) => async (req, res) => { try { if (!enabled()) return res.status(409).json({ error: 'disabled' }); res.json(await fn(req)) } catch (e) { res.status(e instanceof ListError ? 409 : 500).json({ error: code(e) }) } }
      router.get('/list/:sid', on((r) => ({ list: lists.read(r.params.sid) })))
      for (const k of ['tick', 'rename', 'saved']) router.post(`/list/:sid/${k}`, on(async (r) => ({ list: await lists[k](r.params.sid, r.body || {}) })))
      router.post('/word', on((r) => ({ word: lists.card(r.body?.id) })))
    })
  },
}

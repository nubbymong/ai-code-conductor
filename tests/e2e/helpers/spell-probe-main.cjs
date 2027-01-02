// The main script of a plain Electron app with Electron's own spelling defaults (spell-dictionary.spec.ts, #872): one
// hidden window with a text box, and the spell checker's download events with their times since ready. It reads and
// changes nothing else.
const { app, BrowserWindow, session } = require('electron')

const events = []
app.whenReady().then(() => {
  const made = session.defaultSession
  const from = Date.now()
  for (const name of ['spellcheck-dictionary-download-begin', 'spellcheck-dictionary-download-success', 'spellcheck-dictionary-download-failure', 'spellcheck-dictionary-initialized']) {
    made.on(name, (_event, language) => events.push({ name, language, ms: Date.now() - from }))
  }
  const win = new BrowserWindow({ show: false })
  win.loadURL('data:text/html,<textarea autofocus>teh mispelled wrod </textarea>')
  global.spellProbe = () => ({ events, enabled: made.isSpellCheckerEnabled(), languages: made.getSpellCheckerLanguages(), userData: app.getPath('userData') })
})
app.on('window-all-closed', () => app.quit())

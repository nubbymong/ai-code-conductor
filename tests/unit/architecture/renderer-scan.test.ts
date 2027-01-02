// The renderer scan's site finder (2.1.3-beta.42, lane FMAP), over fixture
// sources. A site is one intrinsic element a user can see or touch, or one
// mount of a shared part; each carries its anchor (a test id literal, the
// literal start of a template, or none) and the kinds its code shows. These
// fixtures are the finder's own check: the feature map's judge trusts them.
import { describe, it, expect } from 'vitest'
import { scanFile, scanRenderer, PARTS, type Site } from './renderer-scan'

const sites = (code: string): Site[] => scanFile(code, 'src/renderer/components/Fixture.tsx').sites
const only = (code: string): Site => {
  const found = sites(code)
  expect(found).toHaveLength(1)
  return found[0]
}
const anchors = (s: Site) => s.anchors.map((a) => (a.prefix ? `${a.value}*` : a.value))
const lines = (code: string): number[] => sites(code).map((s) => s.line)

describe('a site of each derived kind', () => {
  it('action: a button, a link with an href, an element with onClick or onDoubleClick, a role of button, link or tab', () => {
    expect(only(`const A = () => <button data-testid="b" type="button" />`).kinds).toEqual(['action'])
    expect(only(`const A = () => <a href="#x" data-testid="l">x</a>`).kinds).toEqual(['action'])
    expect(only(`const A = () => <div onClick={go} data-testid="d" />`).kinds).toEqual(['action'])
    expect(only(`const A = () => <span onDoubleClick={go} />`).kinds).toEqual(['action'])
    expect(only(`const A = () => <div role="tab" data-testid="t" />`).kinds).toEqual(['action'])
    expect(sites(`const A = () => <a>no href, no handler</a>`)).toEqual([])
  })

  it('choice: a select, a checkbox, radio or range input, a switch, aria-checked or aria-pressed (a press that flips is not also an action)', () => {
    expect(only(`const A = () => <select data-testid="s" />`).kinds).toEqual(['choice'])
    expect(only(`const A = () => <input type="checkbox" data-testid="c" />`).kinds).toEqual(['choice'])
    expect(only(`const A = () => <input type="range" />`).kinds).toEqual(['choice'])
    expect(only(`const A = () => <button role="switch" aria-checked={on} onClick={flip} data-testid="sw" />`).kinds).toEqual(['choice'])
    expect(only(`const A = () => <div aria-pressed={on} />`).kinds).toEqual(['choice'])
  })

  it('input: a text field, a search, a number, a text area; a hidden input is nothing', () => {
    expect(only(`const A = () => <input type="text" data-testid="i" />`).kinds).toEqual(['input'])
    expect(only(`const A = () => <input data-testid="i" />`).kinds).toEqual(['input'])
    expect(only(`const A = () => <textarea data-testid="t" />`).kinds).toEqual(['input'])
    // A field's click handler is a stopPropagation, not a press.
    expect(only(`const A = () => <input type="text" onClick={stop} onDoubleClick={stop} data-testid="i" />`).kinds).toEqual(['input'])
    expect(only(`const A = () => <input type="submit" data-testid="i" />`).kinds).toEqual(['action'])
    expect(sites(`const A = () => <input type="hidden" name="x" />`)).toEqual([])
  })

  it('hover: a title, onMouseEnter or onPointerEnter', () => {
    expect(only(`const A = () => <span title="Dismiss" data-testid="h" />`).kinds).toEqual(['hover'])
    expect(only(`const A = () => <div onMouseEnter={show} />`).kinds).toEqual(['hover'])
    expect(only(`const A = () => <div onPointerEnter={show} />`).kinds).toEqual(['hover'])
  })

  it('status: role status, progressbar or meter, and role img with a data-state (a bare role img is not one)', () => {
    expect(only(`const A = () => <div role="status" data-testid="s" />`).kinds).toEqual(['status'])
    expect(only(`const A = () => <div role="progressbar" />`).kinds).toEqual(['status'])
    expect(only(`const A = () => <div role="meter" />`).kinds).toEqual(['status'])
    expect(only(`const A = () => <span role="img" data-state={state} data-testid="m" />`).kinds).toEqual(['status'])
    expect(sites(`const A = () => <span role="img" aria-label="x" />`)).toEqual([])
  })

  it('a role or a type that a condition decides is read in every value it can result in, never in the condition\'s own operands', () => {
    // The tone is compared, not drawn: the roles are 'alert' and 'status'.
    expect(only(`const A = () => <div role={message.tone === 'danger' ? 'alert' : 'status'} data-testid="m" />`).kinds).toEqual(['status'])
    expect(only(`const A = () => <div role={bad ? 'alert' : 'status'} />`).kinds).toEqual(['status'])
    expect(only(`const A = () => <div role={bad ? 'status' : 'alert'} />`).kinds).toEqual(['status'])
    expect(only(`const A = () => <div role={custom || 'status'} />`).kinds).toEqual(['status'])
    // 'button' is only compared: it is no role, so the element is no site.
    expect(sites(`const A = () => <div role={tone === 'button' ? undefined : undefined} />`)).toEqual([])
    expect(only(`const A = () => <input type={secret ? 'checkbox' : 'text'} data-testid="i" />`).kinds.sort()).toEqual(['choice', 'input'])
    expect(sites(`const A = () => <input type={x ? 'hidden' : 'hidden'} />`)).toEqual([])
    // An input that is hidden in one branch only is a field in the other: it is a site.
    expect(only(`const A = () => <input type={hide ? 'hidden' : 'text'} data-testid="i" />`).kinds).toEqual(['input'])
    // The left of && is a test, not a result: only the right is a role.
    expect(only(`const A = () => <div role={tone === 'a' && 'status'} data-testid="m" />`).kinds).toEqual(['status'])
    expect(only(`const A = () => <div role={'button' && 'dialog'} data-testid="m" />`).kinds).toEqual([])
  })

  it('context and drag: onContextMenu, and draggable, onDragStart or onDrop', () => {
    expect(only(`const A = () => <div onContextMenu={open} data-testid="c" />`).kinds).toEqual(['context'])
    expect(only(`const A = () => <div draggable onDragStart={start} data-testid="d" />`).kinds).toEqual(['drag'])
    expect(only(`const A = () => <div onDrop={drop} />`).kinds).toEqual(['drag'])
  })

  it('one element may carry several kinds, and the dialog and alert roles are sites that derive none', () => {
    expect(only(`const A = () => <button title="Close" onClick={x} onContextMenu={y} data-testid="b" />`).kinds).toEqual(['action', 'hover', 'context'])
    expect(only(`const A = () => <div role="dialog" data-testid="d" />`).kinds).toEqual([])
    expect(only(`const A = () => <div role="alert" />`).kinds).toEqual([])
  })

  it('what no user touches is not a site: a plain element, an aria-hidden glyph, a class', () => {
    expect(sites(`const A = () => <div className="x"><span aria-hidden data-testid="lamp" /></div>`)).toEqual([])
  })
})

describe('props spread onto an element, and the disclosure toggle', () => {
  it('a spread of an object of the file\'s own is read as the props it holds: a const, a function that returns it, an inline object', () => {
    const viaConst = only(`const common = { className: 'row', 'data-testid': 'x-row', onClick: light }\nconst A = () => <div {...common} />`)
    expect(viaConst.kinds).toEqual(['action'])
    expect(anchors(viaConst)).toEqual(['x-row'])
    expect(viaConst.loose).toBe(false)
    const viaCall = only(`function handlers(open) {\n  return { role: 'button', tabIndex: 0, onClick: open }\n}\nconst A = () => <div {...handlers(go)} data-testid="card" />`)
    expect(viaCall.kinds).toEqual(['action'])
    expect(anchors(viaCall)).toEqual(['card'])
    expect(only(`const handlers = (open) => ({ role: 'button', onClick: open })\nconst A = () => <div {...handlers(go)} />`).kinds).toEqual(['action'])
    expect(only(`const A = () => <div {...{ onClick: go, title: 'x' }} />`).kinds).toEqual(['action', 'hover'])
  })

  it('a spread name is read in the function the element is in first: two objects of one name in a file are two', () => {
    // Two components each hold a const common; only the first has a handler, so only its element is a site.
    expect(lines('const A = () => {\n  const common = { onClick: go }\n  return <div {...common} />\n}\nconst B = () => {\n  const common = { className: \'x\' }\n  return <div {...common} />\n}')).toEqual([3])
    // A prop the component receives is not another function's const of the same name.
    expect(lines('const A = ({ ...rest }) => <div {...rest} />\nconst B = () => {\n  const rest = { onClick: go }\n  return <div {...rest} />\n}')).toEqual([4])
    // The function's own const wins over the file's; a function with none reads the file's.
    expect(lines('const common = { onClick: go }\nconst A = () => {\n  const common = { className: \'x\' }\n  return <div {...common} />\n}\nconst B = () => <div {...common} />')).toEqual([6])
    // The function around it: a callback inside the component reads the component's const.
    expect(lines('const A = () => {\n  const common = { onClick: go }\n  return items.map((i) => <div key={i} {...common} />)\n}')).toEqual([3])
  })

  it('a name inside an object is read where that object is written, not where the element is: its own local const, its local function, and a file const the component shadows', () => {
    // handlers() returns an object that spreads its own local const.
    expect(only(`function handlers(x) {\n  const base = { onClick: x }\n  return { ...base }\n}\nconst A = () => <div {...handlers(go)} />`).kinds).toEqual(['action'])
    expect(only(`const handlers = (x) => {\n  const base = { title: x }\n  return { ...base }\n}\nconst A = () => <div {...handlers(go)} />`).kinds).toEqual(['hover'])
    // ... or the object that a local function of its own returns.
    expect(only(`function handlers(x) {\n  const make = () => ({ onClick: x })\n  return { ...make() }\n}\nconst A = () => <div {...handlers(go)} />`).kinds).toEqual(['action'])
    // A function nested in a component reads the component's const (the object is written inside both).
    expect(lines('const A = () => {\n  const base = { onClick: go }\n  const props = () => ({ ...base })\n  return <div {...props()} />\n}')).toEqual([4])
    // A file object that spreads a file const reads that const, not a component's const of the same name.
    expect(lines('const common = { onClick: go }\nconst shared = { ...common }\nconst A = () => {\n  const common = { className: \'x\' }\n  return <div {...shared} />\n}')).toEqual([5])
    expect(lines('const common = { className: \'x\' }\nconst shared = { ...common }\nconst A = () => {\n  const common = { onClick: go }\n  return <div {...shared} />\n}')).toEqual([])
    // The element's own spread is still read where the element is: its own function's const first.
    expect(lines('const common = { className: \'x\' }\nconst A = () => {\n  const common = { onClick: go }\n  return <div {...common} />\n}')).toEqual([4])
  })

  it('a method is a scope of its own, and what it returns is its own: two methods hold two consts, and a returned object\'s method is not the function\'s return', () => {
    expect(lines('class A {\n  one() {\n    const common = { onClick: go }\n    return <div {...common} />\n  }\n  two() {\n    const common = { className: \'x\' }\n    return <div {...common} />\n  }\n}')).toEqual([4])
    expect(lines('const o = {\n  one() {\n    const common = { onClick: go }\n    return <div {...common} />\n  },\n  two() {\n    const common = { className: \'x\' }\n    return <div {...common} />\n  },\n}')).toEqual([4])
    expect(sites(`function handlers(x) {\n  return { className: 'a', render() { return { onClick: x } } }\n}\nconst A = () => <div {...handlers(go)} />`)).toEqual([])
    expect(only(`function handlers(x) {\n  return { render() { return { className: 'a' } }, onClick: x }\n}\nconst A = () => <div {...handlers(go)} />`).kinds).toEqual(['action'])
  })

  it('what a function returns is its own return, not a function nested inside it', () => {
    // The inner arrow's onClick is the inner function's: handlers() itself returns only a class.
    expect(sites(`function handlers(open) {\n  const inner = () => { return { onClick: open } }\n  return { className: 'x' }\n}\nconst A = () => <div {...handlers(go)} />`)).toEqual([])
    expect(only(`function handlers(open) {\n  const inner = () => { return { className: 'y' } }\n  return { onClick: open }\n}\nconst A = () => <div {...handlers(go)} />`).kinds).toEqual(['action'])
  })

  it('a spread whose props are no site props, or that the file cannot see, is no site; a component\'s spread is the component\'s', () => {
    expect(sites(`const style = { className: 'x' }\nconst A = () => <div {...style} />`)).toEqual([])
    expect(sites(`const A = ({ ...rest }) => <div {...rest} />`)).toEqual([])
    expect(sites(`const common = { onClick: go }\nconst A = () => <MyThing {...common} />`)).toEqual([])
  })

  it('a test id inside the spread object is read like an attribute, and an attribute written after the spread wins', () => {
    const s = only(`const common = { onClick: go, 'data-testid': id }\nconst A = () => <div {...common} data-testid="own" />`)
    expect(anchors(s)).toEqual(['own'])
    expect(only(`const common = { onClick: go, 'data-testid': id }\nconst A = () => <div {...common} />`).loose).toBe(true)
  })

  it('a summary is a site (it opens and closes its details by a press)', () => {
    expect(only(`const A = () => <details><summary data-testid="more">More</summary></details>`).kinds).toEqual(['action'])
    expect(only(`const A = () => <details><summary title="x">More</summary></details>`).kinds).toEqual(['action', 'hover'])
  })

  it('the machine cards and the memory rows, which take their handlers from an object, are sites', () => {
    const all = scanRenderer()
    const card = all.get('src/renderer/components/machines/Cards.tsx')!.sites.filter((s) => s.kinds.includes('action')).flatMap(anchors)
    expect(card).toEqual(expect.arrayContaining(['machines-this-card', 'remote-machine']))
    const rows = all.get('src/renderer/components/memory/MemoryTree.tsx')!.sites.filter((s) => s.tag === 'div' && s.kinds.includes('action'))
    expect(rows.length).toBeGreaterThanOrEqual(4)
  })
})

describe('the anchor of a site', () => {
  it('a literal test id', () => {
    const s = only(`const A = () => <button data-testid="session-tab" />`)
    expect(anchors(s)).toEqual(['session-tab'])
    expect(s.loose).toBe(false)
  })

  it('a template with a hole in it anchors by its literal start (a prefix)', () => {
    const s = only('const A = () => <span title="x" data-testid={`tab-extra-args-mark-${kind}`} />')
    expect(s.anchors).toEqual([{ value: 'tab-extra-args-mark-', prefix: true }])
    expect(s.loose).toBe(false)
  })

  it('a conditional test id anchors by each literal branch', () => {
    const s = only(`const A = () => <ItemMenu label="x" items={[]} testId={page ? 'page-tab-menu' : 'tab-menu'} />`)
    expect(anchors(s)).toEqual(['page-tab-menu', 'tab-menu'])
    expect(s.loose).toBe(false)
  })

  it('a test id that comes from a prop is loose, and so is a site with none', () => {
    const prop = only(`const A = ({ id }: { id: string }) => <button data-testid={id} />`)
    expect(prop.anchors).toEqual([])
    expect(prop.loose).toBe(true)
    const none = only(`const A = () => <button type="button" />`)
    expect(none.anchors).toEqual([])
    expect(none.loose).toBe(true)
  })

  it('a template that starts with a hole has no literal start: loose', () => {
    const s = only('const A = () => <button data-testid={`${id}-x`} />')
    expect(s.anchors).toEqual([])
    expect(s.loose).toBe(true)
  })

  it('a title that is an empty literal is marked on its site (a hover that says nothing); a title from a value, a comment and a word are not', () => {
    expect(only(`const A = () => <button title="" data-testid="b" />`).emptyTitle).toBe(true)
    expect(only(`const A = () => <button title={''} />`).emptyTitle).toBe(true)
    expect(only(`const A = () => <button title={\`\`} />`).emptyTitle).toBe(true)
    expect(only(`const A = () => <button title={'   '} />`).emptyTitle).toBe(true)
    expect(only(`const A = () => <button title={name} />`).emptyTitle).toBe(false)
    expect(only(`const A = () => <button title="Close" />`).emptyTitle).toBe(false)
    expect(only(`const A = () => <button>{/* title="" */}x</button>`).emptyTitle).toBe(false)
    expect(only(`const A = () => <button />`).emptyTitle).toBe(false)
  })

  it('the file and the line of the site are named', () => {
    const s = only(`const A = () => (\n  <div>\n    <button data-testid="b" />\n  </div>\n)`)
    expect(s.file).toBe('src/renderer/components/Fixture.tsx')
    expect(s.line).toBe(3)
    expect(s.tag).toBe('button')
  })
})

describe('a mount of a shared part is one site, and what the part draws inside is the part\'s own', () => {
  it('every part counts once at its mount, with the kinds a mount derives', () => {
    for (const [part, kinds] of Object.entries(PARTS)) {
      const s = only(`const A = () => <${part} testId="x-${part}" />`)
      expect(s).toMatchObject({ tag: part, part: true, kinds: [...kinds] })
      expect(anchors(s)).toEqual([`x-${part}`])
    }
  })

  it('the part\'s own props are not read as sites: its items are data, not elements', () => {
    const found = sites(`const A = () => <ItemMenu label="x" items={[{ id: 'a', label: 'A', title: 'x', run: go }]} at={at} onClose={close} testId="m" />`)
    expect(found.map((s) => s.tag)).toEqual(['ItemMenu'])
  })

  it('what the caller draws beside or inside a part is the caller\'s: each is its own site', () => {
    const found = sites(`const A = () => <Cap label="x" testId="cap"><button data-testid="b" /><span title="t" /></Cap>`)
    expect(found.map((s) => s.tag)).toEqual(['Cap', 'button', 'span'])
  })

  it('a component of the file\'s own is not a part: its mount is no site', () => {
    expect(sites(`const A = () => <MyThing onClick={go} title="x" />`)).toEqual([])
  })
})

describe('the entries of a menu function', () => {
  const fns = (code: string) => scanFile(code, 'src/renderer/components/Fixture.tsx').functions

  it('each literal id of an item, in the order written; a rule, a group name and a block are not items', () => {
    const [fn] = fns(`
      import { menuRule, menuLabel, menuBlock, type MenuEntry } from './ui/ItemMenu'
      export function fixtureMenu({ go }: { go: () => void }): MenuEntry[] {
        return [
          menuLabel('group', 'Group'),
          { kind: 'label', id: 'label', label: 'Label' },
          { id: 'rename', label: 'Rename…', run: go },
          menuRule('rule'),
          { kind: 'rule', id: 'rule2' },
          { id: 'close', label: 'Close', run: go, red: true },
          menuBlock('block', () => null),
        ]
      }`)
    expect(fn).toMatchObject({ name: 'fixtureMenu', entries: ['rename', 'close'] })
  })

  it('an id the data decides is "*", and an item under a spread or a condition is found', () => {
    const [fn] = fns(`
      import type { MenuEntry } from './ui/ItemMenu'
      export const rows = (tabs: Tab[], pinned: boolean): MenuEntry[] => [
        ...(pinned ? [] : [{ id: 'pin', label: 'Pin', run: x }]),
        ...tabs.map((t) => ({ id: t.key, label: t.name, run: x })),
      ]`)
    expect(fn).toMatchObject({ name: 'rows', entries: ['pin', '*'] })
  })

  it('a row function of the same file that a menu calls writes that menu\'s rows', () => {
    const [, menu] = fns(`
      import type { MenuEntry, MenuItem } from './ui/ItemMenu'
      function row(id: string): MenuItem { return { id: \`r-\${id}\`, label: id, run: x, testId: 'r-item' } }
      export function pickMenu(ids: string[]): MenuEntry[] {
        return [...ids.map((i) => row(i)), { id: 'more', label: 'More', sub: [] }]
      }`)
    expect(menu).toMatchObject({ name: 'pickMenu', entries: ['more', '*'] })
  })

  it('a function that does not name the part\'s entry types as its return type is not a menu function', () => {
    expect(fns(`export const other = () => [{ id: 'a', label: 'A' }]`)).toEqual([])
  })
})

describe('the test ids a file writes', () => {
  it('an id a file only hands on (a testId prop or key, which a shared part writes) is told apart from one it writes itself', () => {
    const { handed } = scanFile(
      'const A = () => <><button data-testid="own" /><NdButton testId="given" /><Dots items={[{ testId: `dot-${k}` }]} /></>',
      'src/renderer/components/Fixture.tsx',
    )
    expect(handed).toEqual([{ value: 'given', prefix: false, titled: false }, { value: 'dot-', prefix: true, titled: false }])
  })

  it('says whether a title is written beside a handed id, the hover of the control it is handed to', () => {
    const read = (code: string) => scanFile(code, 'src/renderer/components/Fixture.tsx').handed.map((h) => (h.titled ? `${h.value} titled` : h.value))
    expect(read('const A = () => <><NdButton title={held} testId="a" /><NdButton testId="b" /><NdButton title="" testId="c" /></>')).toEqual(['a titled', 'b', 'c'])
    expect(read('const A = () => <Dots items={[{ testId: `d-${k}`, title: t.held }, { testId: "e" }]} />')).toEqual(['d- titled', 'e'])
    // A heading a part draws is no hover: its words are read on the page.
    expect(read('const A = () => <><Section title="Sentinel" testId="f" /><RightBar title="Machines" testId="g" /></>')).toEqual(['f', 'g'])
  })

  it('a data-testid attribute, a testId prop, and a testId key of an entry (a literal or a template start)', () => {
    const { testIds } = scanFile(
      'const A = () => <><button data-testid="one" /><Cap testId="two" /></>\nconst row = { id: "r", label: "R", testId: "three" }\nconst B = () => <i data-testid={`four-${n}`} />',
      'src/renderer/components/Fixture.tsx',
    )
    expect(testIds).toEqual([
      { value: 'one', prefix: false },
      { value: 'two', prefix: false },
      { value: 'three', prefix: false },
      { value: 'four-', prefix: true },
    ])
  })
})

describe('the renderer as it is', () => {
  const all = scanRenderer()

  it('the scan reads every file (a broken scan cannot pass empty)', () => {
    expect(all.size).toBeGreaterThan(250)
    const total = [...all.values()].reduce((n, f) => n + f.sites.length, 0)
    expect(total).toBeGreaterThan(1000)
  })

  it('the tab strip\'s file reads as the strip is drawn', () => {
    const tabs = all.get('src/renderer/components/TabBar.tsx')!
    expect(anchors(tabs.sites.find((s) => anchors(s)[0] === 'session-tab')!)).toEqual(['session-tab'])
    expect(tabs.sites.find((s) => anchors(s)[0] === 'session-tab')!.kinds).toEqual(['action', 'hover', 'context'])
    expect(tabs.functions.map((f) => f.name)).toEqual(['overTabsMenu', 'tabMenu', 'pageTabMenu'])
    expect(tabs.functions.find((f) => f.name === 'tabMenu')!.entries).toEqual(['rename', 'close'])
  })
})
